import { describe, expect, it } from "vitest";
import { MAX_QUESTION_CONTEXT, firstReadingNote, questionForReader, readerLabel } from "./reader-context";

describe("what a reader is told about a question", () => {
  it("quotes the printed question on one line", () => {
    expect(questionForReader("A kettle is switched on.\n  Explain why the water gets hot.")).toBe("A kettle is switched on. Explain why the water gets hot.");
    expect(questionForReader(null)).toBe("");
  });
  it("leaves out a tick-box question's Options line", () => {
    expect(questionForReader("Which part focuses light?\nOptions: A Iris | B Cornea | C Pupil")).toBe("Which part focuses light?");
  });
  it("cuts a long question at a word", () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const cut = questionForReader(long);
    expect(cut.length).toBeLessThanOrEqual(MAX_QUESTION_CONTEXT + 1);
    expect(cut.endsWith("…")).toBe(true);
    expect(long.startsWith(cut.slice(0, -1))).toBe(true);
    expect(cut.slice(0, -1).endsWith(" ")).toBe(false);
  });
  it("labels a written answer with its printed question", () => {
    expect(readerLabel({ number: "3(b)", type: "short", question_text: "State one use of copper." }))
      .toBe('Question 3(b). The printed question, for context only: "State one use of copper.". The student\'s answer:');
  });
  it("labels a later answer area, or a question with no wording stored, by number alone", () => {
    expect(readerLabel({ number: "3(b)", type: "short", question_text: "State one use of copper." }, 1)).toBe("Question 3(b): (part 2)");
    expect(readerLabel({ number: "4", type: "calculation", question_text: "" })).toBe("Question 4:");
  });
  it("labels a tick-box question with its options, never the wording twice", () => {
    const label = readerLabel({ number: "1", type: "multiple_choice", question_text: "Which part focuses light?\nOptions: A Iris | B Cornea" });
    expect(label).toBe("Question 1 (tick boxes; the options in printed order are: A Iris | B Cornea):");
  });
  it("takes nothing but the number, type and printed wording: a mark scheme passed by mistake never reaches the label", () => {
    const q = { number: "2", type: "short", question_text: "Name the gas.", mark_scheme: "oxygen (1)" };
    expect(readerLabel(q)).not.toMatch(/oxygen/);
  });
  it("quotes the first reading for the second reader", () => {
    expect(firstReadingNote('the "live" wire\n230 V')).toBe('First reading (may be wrong): "the \\"live\\" wire\\n230 V"');
  });
});
