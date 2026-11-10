/**
 * The font embedded in every generated PDF, and the symbols it must be able to print.
 * jsPDF has no font fallback: a character with no glyph is dropped without warning, so
 * "pH ≤ 7" would print as "pH  7". pdf-fonts.test.ts fails if either weight loses a symbol.
 */
export const PDF_FONT = "DejaVu";
/** Files in src/assets, by jsPDF font style. */
export const PDF_FONT_FILES = { normal: "DejaVuSans.ttf", bold: "DejaVuSans-Bold.ttf" } as const;

/**
 * The marked papers are set in Carlito, which has the proportions of Calibri, so a student's sheet
 * looks like a document a teacher typed. Carlito lacks a few of the symbols below; pdf-text.ts sets
 * those characters in PDF_FONT instead, so nothing is dropped.
 */
export const PAPER_FONT = "Carlito";
export const PAPER_FONT_FILES = { normal: "Carlito-Regular.ttf", bold: "Carlito-Bold.ttf" } as const;

/** Characters that student answers, mark schemes and AI feedback in science can contain. */
export const SCIENCE_SYMBOL_GROUPS = {
  arrows: "→←↔⇌⇒↑↓",
  maths: "≈≤≥≠∞√∆∝∴−×÷±·°",
  superscripts: "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻",
  subscripts: "₀₁₂₃₄₅₆₇₈₉₊₋",
  fractions: "½¼¾",
  greek: "αβγδθλμπρσωΔΩµ",
  marks: "✓✗",
  punctuation: "–—‘’“”…•",
} as const;
export const SCIENCE_SYMBOLS: string[] = Object.values(SCIENCE_SYMBOL_GROUPS).flatMap((group) => [...group]);
