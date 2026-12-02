// Verify debian.erofs against the release's page.json and write a Debian-only
// distros.json for the build. (unkernel.wasm is not listed in page.json: its
// integrity rests on the pinned tag over https.)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const pj = JSON.parse(readFileSync(".cache/page.json", "utf8"));
const d = pj.distros.find((x) => x.name === "debian");
if (!d) throw new Error("no debian entry in page.json");
if (sha(".cache/debian.erofs") !== d.sha256) throw new Error("debian.erofs sha256 mismatch");
console.log("ok debian.erofs", d.image);
writeFileSync("build/release/distros.json", JSON.stringify({ abi: pj.abi, base: pj.base, distros: [d] }, null, "\t"));
