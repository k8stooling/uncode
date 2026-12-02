#!/usr/bin/env node
// Smoke test of a deployed site in headless Chromium: cross-origin isolation,
// boot to the Debian shell, run a command.
//   node deploy/smoke.mjs [http://127.0.0.1:8080/] [--shots DIR]
import { openPage, PROMPT, opt } from "../build/src/web/test/lib.mjs";

const url = process.argv.slice(2).find((a) => /^https?:/.test(a)) ?? "http://127.0.0.1:8080/";
const page = await openPage("smoke", { shots: opt("shots", undefined) });
let ok = false;
try {
	await page.emulate({ width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
	const t0 = performance.now();
	await page.goto(url);
	await page.waitScreen(PROMPT, "shell prompt");
	console.log(`shell prompt after ${((performance.now() - t0) / 1000).toFixed(1)} s`);
	const iso = await page.evaluate("({isolated: crossOriginIsolated, sab: typeof SharedArrayBuffer})");
	if (!iso.isolated || iso.sab !== "function") throw new Error(`not cross-origin isolated: ${JSON.stringify(iso)}`);
	await page.evaluate(`globalThis.kernel.sendInput("grep PRETTY /etc/os-release; uname -m; echo $((7*6))\\r")`);
	const s = await page.waitScreen("/^42\\s*$/m", "command output");
	if (!/Debian/.test(s) || !/aarch64/.test(s)) throw new Error("not Debian/aarch64:\n" + s);
	console.log(s.split("\n").filter((l) => l.trim()).slice(-4).map((l) => `  | ${l}`).join("\n"));
	console.log("distro:", await page.evaluate("KW.config.distro?.url ?? ''"));
	if (page.shot) await page.shot("smoke.png");
	ok = true;
} catch (e) {
	console.error("SMOKE FAILED:", e.message);
	console.error("exceptions:", page.exceptions);
} finally {
	await page.close();
}
process.exit(ok ? 0 : 1);
