// Nitro inlines index.html as a JS string in the server bundle's
// renderer-template chunk. The page itself is fully static, so pull the HTML
// out and write it to <output>/public/index.html for a plain web server.
// Usage: node deploy/extract-index.mjs web/.output
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? "web/.output");
const chunk = path.join(out, "server/_chunks/renderer-template.mjs");
if (!existsSync(chunk)) throw new Error(`missing ${chunk}`);
const src = readFileSync(chunk, "utf8");
const m = src.match(/new HTTPResponse\(("(?:[^"\\]|\\.)*"),/);
if (!m) throw new Error("renderer template literal not found");
const html = new Function(`return ${m[1]}`)(); // a JS string literal (may hold raw tabs), our own build output
if (!/<!doctype html>/i.test(html) || !html.includes("/assets/")) throw new Error("extracted HTML looks wrong");
writeFileSync(path.join(out, "public/index.html"), html);
console.log(`wrote public/index.html (${html.length} bytes)`);
