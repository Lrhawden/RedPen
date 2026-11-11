import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import { fontRuns, setPdfProducer, wrapText } from "./pdf-text";

describe("cutting text into font runs", () => {
  const plain = (ch: string) => ch.charCodeAt(0) < 0x2000;
  it("keeps text the main font can draw in one run", () => {
    expect(fontRuns("pH is 7", plain)).toEqual([{ text: "pH is 7", main: true }]);
  });
  it("puts each stretch the main font lacks in its own run, in order", () => {
    expect(fontRuns("A ⇌ B ✓✓", plain)).toEqual([
      { text: "A ", main: true }, { text: "⇌", main: false }, { text: " B ", main: true }, { text: "✓✓", main: false },
    ]);
  });
  it("loses no characters", () => {
    const text = "2Mg + O₂ → 2MgO ∴ ✓";
    expect(fontRuns(text, plain).map((r) => r.text).join("")).toBe(text);
  });
  it("gives no runs for empty text", () => expect(fontRuns("", plain)).toEqual([]));
});

describe("wrapping text", () => {
  const chars = (s: string) => s.length;
  it("breaks between words at the width", () => {
    expect(wrapText("the cat sat on the mat", 11, chars)).toEqual(["the cat sat", "on the mat"]);
  });
  it("keeps the writer's line breaks and drops blank lines", () => {
    expect(wrapText("one two\n\nthree", 20, chars)).toEqual(["one two", "three"]);
  });
  it("cuts a word that is wider than the line", () => {
    expect(wrapText("ab abcdefghij", 4, chars)).toEqual(["ab", "abcd", "efgh", "ij"]);
  });
  it("gives no lines for empty text", () => {
    expect(wrapText("", 10, chars)).toEqual([]);
    expect(wrapText("  \n ", 10, chars)).toEqual([]);
  });
});

describe("the PDF producer field", () => {
  const bytes = () => new Uint8Array(new jsPDF().text("x", 10, 10).output("arraybuffer"));
  const ascii = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
  it("replaces jsPDF's name without moving a byte", () => {
    const before = bytes(), after = setPdfProducer(before, "TestMarking");
    expect(ascii(before)).toMatch(/\/Producer \(jsPDF [\d.]+\)/);
    expect(ascii(after)).toMatch(/\/Producer \(TestMarking\) *\n/);
    expect(ascii(after)).not.toContain("jsPDF");
    expect(after.length).toBe(before.length);
    expect(ascii(after).replace(/\/Producer \(TestMarking\) */, "")).toBe(ascii(before).replace(/\/Producer \(jsPDF [\d.]+\)/, ""));
  });
  it("leaves the file alone when the name will not fit or is not plain text", () => {
    const before = bytes();
    expect(setPdfProducer(before, "A much longer producer name than jsPDF has")).toBe(before);
    expect(setPdfProducer(before, "Scan(Mark)")).toBe(before);
  });
  it("leaves a file with no producer alone", () => {
    const other = new TextEncoder().encode("%PDF-1.3 nothing here");
    expect(setPdfProducer(other, "TestMarking")).toBe(other);
  });
});
