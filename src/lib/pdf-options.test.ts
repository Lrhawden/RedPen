import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PDFJS_FOLDERS, PDF_DOCUMENT_OPTIONS, UNREADABLE_SCAN_MESSAGE, everyPageBlank } from "./pdf-options";

const root = join(__dirname, "..", "..");

describe("pdf.js document options", () => {
  it("point at the WebAssembly decoders, without which photocopier scans render blank", () => {
    expect(PDF_DOCUMENT_OPTIONS.wasmUrl).toBe("/pdfjs/wasm/");
  });
  it("point at the font, character-map and colour data too", () => {
    expect(PDF_DOCUMENT_OPTIONS).toMatchObject({ standardFontDataUrl: "/pdfjs/standard_fonts/", cMapUrl: "/pdfjs/cmaps/", cMapPacked: true, iccUrl: "/pdfjs/iccs/" });
  });
  it("every folder a URL names is one the copy script copies and the installed pdf.js ships", () => {
    const script = readFileSync(join(root, "scripts", "copy-pdfjs.mjs"), "utf8");
    for (const folder of PDFJS_FOLDERS) {
      expect(Object.values(PDF_DOCUMENT_OPTIONS).some((v) => v === `/pdfjs/${folder}/`), folder).toBe(true);
      expect(script, folder).toContain(`"${folder}"`);
      expect(existsSync(join(root, "node_modules", "pdfjs-dist", folder)), folder).toBe(true);
    }
    expect(existsSync(join(root, "node_modules", "pdfjs-dist", "wasm", "jbig2.wasm"))).toBe(true);
  });
  it("are used by every call that opens a PDF", () => {
    const files = readdirSync(__dirname).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(".test."));
    const calls = files.flatMap((f) => (readFileSync(join(__dirname, f), "utf8").match(/getDocument\([^)]*\)/g) ?? []).map((call) => `${f}: ${call}`));
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toContain("...PDF_DOCUMENT_OPTIONS");
  });
  it("the build and dev scripts copy the files first", () => {
    const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts as Record<string, string>;
    expect(scripts["prebuild"]).toContain("copy-pdfjs");
    expect(scripts["predev"]).toContain("copy-pdfjs");
  });
});

describe("a scan whose pages all come out blank", () => {
  it("is treated as unreadable, not as blank paper", () => {
    expect(everyPageBlank([true, true, true])).toBe(true);
    expect(UNREADABLE_SCAN_MESSAGE).toBe("We couldn't read the images in this scan. Try scanning again in greyscale.");
  });
  it("is fine when any page has content, or there are no pages yet", () => {
    expect(everyPageBlank([true, false, true])).toBe(false);
    expect(everyPageBlank([])).toBe(false);
  });
});
