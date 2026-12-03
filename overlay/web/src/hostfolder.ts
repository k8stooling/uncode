// SPDX-License-Identifier: MIT
// uncode: pick a host folder with showDirectoryPicker (a click is required), remember its handle
// in IndexedDB so the next visit only needs a "Reconnect" click, and mount it at /mnt/host.
import { HostDirFs } from "./hostfs.ts";
import { KW } from "./kw.ts";
import type { KernelHandle, Mount } from "./sdk.ts";

export const HOST_MOUNT = "/mnt/host";
const DB = "uncode-hostfs", STORE = "handles", KEY = "dir";
type Dir = FileSystemDirectoryHandle;
type Perm = { queryPermission(o: { mode: string }): Promise<PermissionState>; requestPermission(o: { mode: string }): Promise<PermissionState> };

export const hostFolderSupported = (): boolean => typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";

function idb(): Promise<IDBDatabase> {
	return new Promise((res, rej) => {
		const r = indexedDB.open(DB, 1);
		r.onupgradeneeded = () => r.result.createObjectStore(STORE);
		r.onsuccess = () => res(r.result);
		r.onerror = () => rej(r.error);
	});
}
async function saveHandle(h: Dir): Promise<void> {
	const db = await idb();
	try { await new Promise<void>((res, rej) => { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(h, KEY); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); } finally { db.close(); }
}
async function loadHandle(): Promise<Dir | undefined> {
	const db = await idb();
	try { return await new Promise<Dir | undefined>((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).get(KEY); r.onsuccess = () => res(r.result as Dir | undefined); r.onerror = () => rej(r.error); }); } finally { db.close(); }
}
/** The remembered folder's name, or null (also where IndexedDB is unavailable). */
export async function savedFolderName(): Promise<string | null> {
	try { return (await loadHandle())?.name ?? null; } catch { return null; }
}

let current: Mount | undefined;
export const hostMounted = (): boolean => !!current?.mounted;

/**
 * Pick (or with `reuse`, reconnect to the remembered) folder and mount it at /mnt/host.
 * Call it from a click handler: the picker and the permission prompt need a user gesture.
 * Returns the folder's name.
 */
export async function mountHostFolder(opts: { reuse?: boolean; readOnly?: boolean } = {}): Promise<string> {
	if (!hostFolderSupported()) throw new Error("This browser cannot open host folders (use Chrome or Edge).");
	const vm = KW.vm as KernelHandle | undefined; // as showcase.ts does
	if (!vm) throw new Error("The system is not running yet.");
	const mode = opts.readOnly ? "read" : "readwrite";
	let dir: Dir | undefined = opts.reuse ? await loadHandle().catch(() => undefined) : undefined;
	if (dir) {
		const p = dir as unknown as Perm;
		if ((await p.queryPermission({ mode })) !== "granted" && (await p.requestPermission({ mode })) !== "granted") dir = undefined;
	}
	if (!dir) dir = await (globalThis as unknown as { showDirectoryPicker(o: { mode: string; id: string }): Promise<Dir> }).showDirectoryPicker({ mode, id: "uncode-host" });
	await saveHandle(dir).catch(() => { /* remembering is optional */ });
	if (current?.mounted) await current.unmount();
	current = await vm.mount(HOST_MOUNT, new HostDirFs(dir, !!opts.readOnly), { readOnly: !!opts.readOnly });
	return dir.name;
}

export async function unmountHostFolder(): Promise<void> {
	if (current?.mounted) await current.unmount();
	current = undefined;
}
