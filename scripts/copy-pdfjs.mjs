// Runs before `dev` and `build` (see package.json).
//
// pdf.js decodes some images with WebAssembly, notably the JBIG2 that office photocopiers put in
// scanned PDFs, and needs its font and colour data for others. It fetches those files at run time
// from the URLs in src/lib/pdf-options.ts, so they have to be served by the site: without them a
// photocopier scan renders as blank white pages. They ship inside the pdfjs-dist package, so copy
// them into public/pdfjs (git-ignored) rather than committing 4 MB of binaries.
import { cp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";

const from = "node_modules/pdfjs-dist";
const to = "public/pdfjs";
const folders = ["wasm", "standard_fonts", "cmaps", "iccs"];

for (const folder of folders) {
  if (!existsSync(`${from}/${folder}`)) throw new Error(`${from}/${folder} is missing: has pdfjs-dist changed its layout?`);
}
await rm(to, { recursive: true, force: true });
for (const folder of folders) await cp(`${from}/${folder}`, `${to}/${folder}`, { recursive: true });
console.log(`Copied pdf.js decoder, font and colour files to ${to}`);
