#!/usr/bin/env node
// Headless test of the host-folder mount. showDirectoryPicker needs a human, so the test
// mounts an OPFS directory instead: the same FileSystemDirectoryHandle type, same HostDirFs code.
//   node deploy/hostfs-test.mjs [http://127.0.0.1:8080/]
import { openPage, PROMPT } from "../build/src/web/test/lib.mjs";

const url = process.argv.slice(2).find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:8080/";
const page = await openPage("hostfs");
let ok = false;
const run = async (cmd, marker) => {
	await page.evaluate(`globalThis.kernel.sendInput(${JSON.stringify(cmd + `; echo ${marker}-$?\r`)})`);
	return page.waitScreen(new RegExp(`^${marker}-\\d+\\s*$`, "m"), marker);
};
try {
	await page.emulate({ width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
	await page.goto(url);
	await page.waitScreen(PROMPT, "shell prompt");
	// A host folder with a file and a subdirectory, made in OPFS.
	const mounted = await page.evaluate(`(async () => {
		const root = await navigator.storage.getDirectory();
		const d = await root.getDirectoryHandle("hosttest", { create: true });
		for await (const k of d.keys()) await d.removeEntry(k, { recursive: true });
		const f = await (await d.getFileHandle("hello.txt", { create: true })).createWritable();
		await f.write("hello from the host\\n"); await f.close();
		await d.getDirectoryHandle("sub", { create: true });
		const { HostDirFs } = await import("/src/hostfs.ts");
		const vm = KW.vm;
		const m = await vm.mount("/mnt/host", new HostDirFs(d, false), {});
		globalThis.__dir = d;
		return m.mounted;
	})()`);
	console.log("mounted:", mounted);
	const checks = [
		["ls /mnt/host", "LS", /hello\.txt/, "lists the host file"],
		["cat /mnt/host/hello.txt", "CAT", /hello from the host/, "reads the host file"],
		["echo from-guest > /mnt/host/new.txt && cat /mnt/host/new.txt", "WR", /from-guest/, "guest creates and reads a file"],
		["mkdir /mnt/host/sub/deep && echo x >> /mnt/host/sub/deep/a && printf more >> /mnt/host/sub/deep/a && wc -c < /mnt/host/sub/deep/a", "APP", /^6\s*$/m, "mkdir, append"],
		["mv /mnt/host/new.txt /mnt/host/moved.txt && ls /mnt/host", "MV", /moved\.txt/, "rename a file"],
		["rm /mnt/host/moved.txt && rmdir /mnt/host/sub/deep 2>&1; rm -r /mnt/host/sub/deep && ls /mnt/host/sub | wc -l", "RM", /^0\s*$/m, "remove file and tree"],
		['mkdir /mnt/host/many && cd /mnt/host/many && for i in $(seq 1 300); do echo "file $i" > f$i.txt; done; ls | wc -l; cat f*.txt | wc -l', "MANY", /^300\s*$/m, "300 small files"],

		["head -c 3000000 /dev/urandom > /mnt/host/big.bin && sha256sum /mnt/host/big.bin | cut -c1-16 && wc -c < /mnt/host/big.bin", "BIG", /3000000/, "3 MB file write"],
	];
	for (const [cmd, tag, re, what] of checks) {
		const s = await run(cmd, tag);
		const pass = re.test(s);
		console.log(`${pass ? "PASS" : "FAIL"}  ${what}`);
		if (!pass) { console.log(s.split("\n").slice(-8).join("\n")); throw new Error(what); }
	}
	// What the guest wrote is really in the host directory.
	const host = await page.evaluate(`(async () => { const d = globalThis.__dir, o = {}; for await (const [n, h] of d.entries()) o[n] = h.kind === "file" ? (await h.getFile()).size : "dir"; return JSON.stringify(o); })()`);
	console.log("host side:", host);
	if (!/"big.bin":3000000/.test(host) || !/"hello.txt":20/.test(host)) throw new Error("host side does not match");
	ok = true;
} catch (e) {
	console.error("FAILED:", e.message);
	console.error("exceptions:", page.exceptions.slice(0, 5));
} finally {
	await page.close();
}
process.exit(ok ? 0 : 1);
