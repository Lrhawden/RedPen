import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import { PDF_FONT, PDF_FONT_FILES, SCIENCE_SYMBOLS } from "./pdf-fonts";

const assets = join(__dirname, "../assets");
const styles = Object.keys(PDF_FONT_FILES) as (keyof typeof PDF_FONT_FILES)[];

/** Registers the embedded fonts the way pdf-fonts.browser.ts does, then asks jsPDF which characters it can draw. */
function glyphs(style: keyof typeof PDF_FONT_FILES) {
  const doc = new jsPDF();
  const file = PDF_FONT_FILES[style];
  doc.addFileToVFS(file, readFileSync(join(assets, file)).toString("base64"));
  doc.addFont(file, PDF_FONT, style);
  const font = doc.setFont(PDF_FONT, style).getFont() as unknown as { metadata?: { cmap?: { unicode?: { codeMap?: Record<number, number> } } } };
  const codeMap = font.metadata?.cmap?.unicode?.codeMap;
  if (!codeMap) throw new Error(`jsPDF could not read a Unicode character map from ${file}`);
  return codeMap;
}
const missing = (text: Iterable<string>, codeMap: Record<number, number>) =>
  [...text].filter((ch) => !codeMap[ch.codePointAt(0)!]).map((ch) => `${ch} (U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`);

describe("embedded PDF fonts", () => {
  it.each(styles)("%s weight has a glyph for every science symbol", (style) => {
    expect(missing(SCIENCE_SYMBOLS, glyphs(style))).toEqual([]);
  });
  it.each(styles)("%s weight has printable ASCII and the reaction and inequality examples", (style) => {
    const ascii = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)).join("");
    const examples = "N₂ + 3H₂ ⇌ 2NH₃, 2Mg + O₂ → 2MgO, pH ≤ 7, x ≠ 0, ∆H ≈ −92 kJ/mol, Cu²⁺ + 2e⁻ → Cu";
    expect(missing((ascii + examples).replaceAll(" ", ""), glyphs(style))).toEqual([]);
  });
  it("the check notices a character the font cannot draw", () => {
    expect(missing("a中→", glyphs("normal"))).toEqual(["中 (U+4E2D)"]);
  });
  it("the fonts shipped are exactly the checked files, loaded by pdf-fonts.browser.ts, with a licence beside them", () => {
    const files = readdirSync(assets);
    expect(files.filter((f) => /\.(ttf|otf|woff2?)$/i.test(f)).sort()).toEqual(Object.values(PDF_FONT_FILES).sort());
    expect(files.some((f) => /LICENSE/i.test(f))).toBe(true);
    const loader = readFileSync(join(__dirname, "pdf-fonts.browser.ts"), "utf8");
    for (const file of Object.values(PDF_FONT_FILES)) expect(loader).toContain(`"@/assets/${file}?url"`);
  });
});
