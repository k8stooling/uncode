// SPDX-License-Identifier: MIT
// uncode: mount a folder of the host in the guest (/mnt/host), picked with the
// browser's File System Access API (showDirectoryPicker, Chromium-based browsers).
// HostDirFs implements the SDK's Fs (js/core/fs.ts) over a FileSystemDirectoryHandle;
// the 9p server and these handlers run on the page's thread, also in worker mode.
// Not supported by the API: hard links, symlinks, Unix owners and permission bits.
import { FsError, type Fs, type FsAttr, type FsDirEntry, type FsFile, type FsOpenFlags, type FsSetAttr } from "./sdk.ts";

type Dir = FileSystemDirectoryHandle;
type Writable = { write(d: unknown): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
type WritableFile = { createWritable(o: { keepExistingData: boolean }): Promise<Writable> };

/** Map a DOMException of the File System Access API to the errno the guest should see. */
function fsErr(e: unknown, what: string): FsError {
	if (e instanceof FsError) return e;
	const n = (e as { name?: string })?.name;
	const code = n === "NotFoundError" ? "ENOENT" : n === "TypeMismatchError" ? "ENOTDIR"
		: n === "NotAllowedError" || n === "SecurityError" || n === "NoModificationAllowedError" ? "EACCES"
		: n === "InvalidModificationError" ? "ENOTEMPTY" : n === "QuotaExceededError" ? "ENOSPC" : n === "TypeError" ? "EINVAL" : "EIO";
	return new FsError(code, `${what}: ${(e as Error)?.message ?? n ?? e}`);
}
const errName = (e: unknown): string | undefined => (e as { name?: string })?.name;
const parts = (p: string): string[] => p.split("/").filter(Boolean);

/** Run `fn` with a writable stream on the file (existing data kept); closed on success, aborted on failure. */
async function withWritable(h: FileSystemFileHandle, fn: (w: Writable) => Promise<void>): Promise<void> {
	let w: Writable | undefined;
	try {
		w = await (h as unknown as WritableFile).createWritable({ keepExistingData: true });
		await fn(w);
		await w.close();
	} catch (e) {
		try { await w?.abort(); } catch { /* already closed */ }
		throw fsErr(e, h.name);
	}
}

export class HostDirFs implements Fs {
	#root: Dir;
	#readOnly: boolean;
	/** Modes set by chmod: the API has none, so they live for the session (so `chmod +x x.sh; ./x.sh` works). */
	#modes = new Map<string, number>();
	constructor(root: Dir, readOnly = false) { this.#root = root; this.#readOnly = readOnly; }

	async #dir(path: string): Promise<Dir> {
		let d = this.#root;
		try { for (const n of parts(path)) d = await d.getDirectoryHandle(n); } catch (e) { throw fsErr(e, path); }
		return d;
	}
	/** The parent directory handle and the entry's name. */
	async #parent(path: string): Promise<[Dir, string]> {
		const p = parts(path);
		const name = p.pop();
		if (!name) throw new FsError("EINVAL", "root");
		return [await this.#dir("/" + p.join("/")), name];
	}
	#rw(): void { if (this.#readOnly) throw new FsError("EROFS"); }

	async getattr(path: string): Promise<FsAttr> {
		if (!parts(path).length) return { type: "dir", mode: this.#readOnly ? 0o555 : 0o755 };
		const [dir, name] = await this.#parent(path);
		try {
			const f = await (await dir.getFileHandle(name)).getFile();
			return { type: "file", mode: this.#modes.get(path) ?? (this.#readOnly ? 0o444 : 0o644), size: f.size, mtimeMs: f.lastModified, atimeMs: f.lastModified, ctimeMs: f.lastModified };
		} catch (e) {
			if (errName(e) !== "TypeMismatchError" && errName(e) !== "NotFoundError") throw fsErr(e, path);
		}
		try { await dir.getDirectoryHandle(name); return { type: "dir", mode: this.#readOnly ? 0o555 : 0o755 }; } catch (e) { throw fsErr(e, path); }
	}

	async readdir(path: string): Promise<FsDirEntry[]> {
		const d = await this.#dir(path);
		const out: FsDirEntry[] = [];
		try {
			// entries() is async-iterable in Chromium; not in every TS lib.
			for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries())
				out.push({ name, type: h.kind === "directory" ? "dir" : "file" });
		} catch (e) { throw fsErr(e, path); }
		return out;
	}

	async open(path: string, flags: FsOpenFlags): Promise<FsFile> {
		if (flags.write) this.#rw();
		const [dir, name] = await this.#parent(path);
		let h: FileSystemFileHandle;
		try { h = await dir.getFileHandle(name); } catch (e) { throw fsErr(e, path); }
		const file = this.#file(h, path);
		if (flags.truncate) await file.setattr!({ size: 0 });
		return file;
	}

	async create(path: string, _mode: number): Promise<FsFile> {
		this.#rw();
		const [dir, name] = await this.#parent(path);
		let exists = true;
		try { await dir.getFileHandle(name); } catch (e) {
			if (errName(e) === "NotFoundError") exists = false;
			else if (errName(e) !== "TypeMismatchError") throw fsErr(e, path);
		}
		if (exists) throw new FsError("EEXIST", path);
		try { return this.#file(await dir.getFileHandle(name, { create: true }), path); } catch (e) { throw fsErr(e, path); }
	}

	/** One open file. Each write is its own short-lived writable: simple, and on disk when it returns. */
	#file(h: FileSystemFileHandle, path: string): FsFile {
		const ro = this.#readOnly, modes = this.#modes;
		return {
			async read(offset, length) {
				try { return new Uint8Array(await (await h.getFile()).slice(offset, offset + length).arrayBuffer()); } catch (e) { throw fsErr(e, h.name); }
			},
			async write(offset, data) {
				if (ro) throw new FsError("EROFS");
				await withWritable(h, (w) => w.write({ type: "write", position: offset, data }));
				return data.length;
			},
			async getattr() {
				try { const f = await h.getFile(); return { type: "file", mode: modes.get(path) ?? (ro ? 0o444 : 0o644), size: f.size, mtimeMs: f.lastModified }; } catch (e) { throw fsErr(e, h.name); }
			},
			async setattr(a: FsSetAttr) {
				if (a.size === undefined) return; // mode, owner and times cannot be set through the API
				if (ro) throw new FsError("EROFS");
				await withWritable(h, (w) => w.write({ type: "truncate", size: a.size }));
			},
		};
	}

	async mkdir(path: string, _mode: number): Promise<void> {
		this.#rw();
		const [dir, name] = await this.#parent(path);
		let exists = true;
		try { await dir.getDirectoryHandle(name); } catch (e) {
			if (errName(e) === "NotFoundError") exists = false;
			else if (errName(e) !== "TypeMismatchError") throw fsErr(e, path);
		}
		if (exists) throw new FsError("EEXIST", path);
		try { await dir.getDirectoryHandle(name, { create: true }); } catch (e) { throw fsErr(e, path); }
	}

	async remove(path: string, isDir: boolean): Promise<void> {
		this.#rw();
		const [dir, name] = await this.#parent(path);
		try {
			if (isDir) {
				const d = await dir.getDirectoryHandle(name);
				for await (const _ of (d as unknown as { keys(): AsyncIterable<string> }).keys()) throw new FsError("ENOTEMPTY", path);
			} else {
				await dir.getFileHandle(name);
			}
			await dir.removeEntry(name);
			this.#modes.delete(path);
		} catch (e) {
			if (errName(e) === "TypeMismatchError") throw new FsError(isDir ? "ENOTDIR" : "EISDIR", path);
			throw fsErr(e, path);
		}
	}

	/** Files only: the API has no directory move (the guest's mv then copies, or fails with EXDEV). */
	async rename(from: string, to: string): Promise<void> {
		this.#rw();
		const [sd, sn] = await this.#parent(from);
		const [dd, dn] = await this.#parent(to);
		let src: FileSystemFileHandle;
		try { src = await sd.getFileHandle(sn); } catch (e) {
			if (errName(e) === "TypeMismatchError") throw new FsError("EXDEV", `${from}: directories cannot be renamed on a host folder`);
			throw fsErr(e, from);
		}
		const mv = (src as unknown as { move?(dir: Dir, name: string): Promise<void> }).move;
		if (!mv) throw new FsError("EXDEV", "rename is not supported by this browser");
		try { await mv.call(src, dd, dn); } catch (e) { throw fsErr(e, from); }
		const m = this.#modes.get(from);
		if (m !== undefined) { this.#modes.delete(from); this.#modes.set(to, m); }
	}

	/**
	 * chmod, touch, cp -p, tar, git: by path (a file that is not open). Without this method the
	 * 9p server answers EROFS to all of them. Size goes to the file; mode is kept for the session;
	 * owner and times cannot be set through the API and are accepted and ignored.
	 */
	async setattr(path: string, a: FsSetAttr): Promise<void> {
		this.#rw();
		if (a.size !== undefined) {
			const [dir, name] = await this.#parent(path);
			let h: FileSystemFileHandle;
			try { h = await dir.getFileHandle(name); } catch (e) { throw fsErr(e, path); }
			await withWritable(h, (w) => w.write({ type: "truncate", size: a.size }));
		}
		if (a.mode !== undefined) await this.getattr(path).then(() => this.#modes.set(path, a.mode! & 0o7777));
	}

	async statfs() { return { bsize: 4096, blocks: 1 << 24, bfree: 1 << 23, files: 1 << 20, ffree: 1 << 19 }; }
}

