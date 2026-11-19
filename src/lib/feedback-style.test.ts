import { describe, expect, it } from "vitest";
import { FEEDBACK_WRITING, answerStrings, checkFeedback, feedbackWritingText, givesAnswer, guardFeedback, sameQuestion, tidyFeedback } from "./feedback-style";

describe("tidying model-written feedback", () => {
  it("turns a semicolon into a full stop and starts a new sentence", () => {
    expect(tidyFeedback("'Straight' is not accepted here; you need to say the graph is horizontal."))
      .toBe("'Straight' is not accepted here. You need to say the graph is horizontal.");
  });
  it("turns a dash between words into a comma", () => {
    expect(tidyFeedback("Salt dissolves — it passes through the filter paper.")).toBe("Salt dissolves, it passes through the filter paper.");
    expect(tidyFeedback("Salt dissolves – it passes through.")).toBe("Salt dissolves, it passes through.");
    expect(tidyFeedback("Salt dissolves - it passes through.")).toBe("Salt dissolves, it passes through.");
  });
  it("reads an unspaced dash between numbers as a range", () => {
    expect(tidyFeedback("Universal indicator is red at pH 1–3.")).toBe("Universal indicator is red at pH 1 to 3.");
  });
  it("leaves sums, minus signs and hyphenated words alone", () => {
    expect(tidyFeedback("Work out 12 - 4.5 = 7.5 first.")).toBe("Work out 12 - 4.5 = 7.5 first.");
    expect(tidyFeedback("Work out 12 – 4.5 = 7.5 first.")).toBe("Work out 12 – 4.5 = 7.5 first.");
    expect(tidyFeedback("∆H ≈ −92 kJ/mol and Cu²⁺ + 2e⁻ → Cu")).toBe("∆H ≈ −92 kJ/mol and Cu²⁺ + 2e⁻ → Cu");
    expect(tidyFeedback("Section B-C is the flat, non-rising part.")).toBe("Section B-C is the flat, non-rising part.");
  });
  it("drops exclamation marks and markdown", () => {
    expect(tidyFeedback("**Good**: you used `Rf` correctly!")).toBe("Good: you used Rf correctly.");
  });
  it("leaves plain feedback exactly as it was", () => {
    const plain = "You ticked A (salt and water), but salt dissolves, so it passes through filter paper. Choose C, because sand is insoluble.";
    expect(tidyFeedback(plain)).toBe(plain);
  });
  it("copes with empty text", () => expect(tidyFeedback("  ")).toBe(""));
});

describe("the writing rules in the feedback prompt", () => {
  it("are one rule a line", () => expect(feedbackWritingText().split("\n")).toHaveLength(FEEDBACK_WRITING.length));
  it("pass their own punctuation rules", () => {
    for (const rule of FEEDBACK_WRITING) expect(rule).not.toMatch(/[–—;!]/);
  });
});

describe("the feedback quality guard", () => {
  it("flags generic advice", () => {
    for (const t of ["Add more detail.", "Revise this topic.", "Read the question carefully.", "Be more specific about the gas.", "Check your work."]) {
      expect(checkFeedback(t)).toContain("generic");
    }
    expect(checkFeedback("You named the gas as oxygen. It is carbon dioxide.")).toEqual([]);
  });
  it("flags more than two sentences", () => {
    expect(checkFeedback("One. Two. Three.")).toContain("too_long");
    expect(checkFeedback("One. Two.")).toEqual([]);
  });
  it("flags a hint that gives the mark-scheme answer, and not a fix that does", () => {
    const answers = answerStrings("tendon / ligament (1)\nAdditional guidance: OWTTE", { question: "Name the tissue that joins muscle to bone." });
    expect(answers).toContain("tendon");
    expect(checkFeedback("The word you need is tendon.", { style: "hint", answers })).toContain("gives_answer");
    expect(checkFeedback("The word you need is tendon.", { style: "fix", answers })).toEqual([]);
    expect(checkFeedback("Your word names a different tissue. Check which tissue joins muscle to bone.", { style: "hint", answers })).toEqual([]);
  });
  it("treats a calculation's numbers the student did not write as the answer", () => {
    const answers = answerStrings("moment = 30 × 0.5 (1)\n= 15 Nm (1)", { question: "A 30 N force acts 0.5 m from a pivot. Calculate the moment.", studentAnswer: "30 x 0.5 = 1.5" });
    expect(answers).toContain("15");
    expect(answers).not.toContain("30");
    expect(givesAnswer("Your answer should be 15 Nm.", answers)).toBe(true);
    expect(givesAnswer("Your second step has an error in the units. Find it and correct it.", answers)).toBe(false);
    expect(givesAnswer("Your answer of 1.5 is ten times too small.", answers)).toBe(false);
  });
  it("leaves out words already in the question or the student's answer", () => {
    expect(answerStrings("light energy", { studentAnswer: "it gives out light energy" })).toEqual([]);
  });
  it("takes the correct option's text", () => {
    expect(answerStrings("Correct option: C Pupil")).toContain("Pupil");
  });
  it("flags a retry that repeats the question", () => {
    const q = "A 30 N force acts 0.5 m from a pivot. Calculate the moment.";
    expect(checkFeedback(q, { field: "retry", original: q })).toEqual(["retry_same"]);
    expect(sameQuestion("A 30 N force acts 0.5 m from the pivot. Calculate its moment.", q)).toBe(true);
    expect(sameQuestion("A 12 N force acts 0.25 m from a pivot. Calculate the moment.", q)).toBe(false);
    expect(sameQuestion("A child of weight 400 N sits 2 m from the pivot of a see-saw. Work out the moment.", q)).toBe(false);
  });
});

describe("applying the guard", () => {
  it("drops a generic sentence and keeps the rest", () => {
    expect(guardFeedback("You named the wrong gas. Revise this topic.").text).toBe("You named the wrong gas.");
  });
  it("cuts a comment to two sentences", () => {
    expect(guardFeedback("One. Two. Three.").text).toBe("One. Two.");
  });
  it("drops the hint sentence that gives the answer", () => {
    const answers = ["tendon"];
    expect(guardFeedback("Your word names a different tissue. The answer is tendon.", { style: "hint", answers }).text).toBe("Your word names a different tissue.");
    expect(guardFeedback("It is a tendon.", { style: "hint", answers }).text).toBe("");
  });
  it("drops a generic www or ebi point whole", () => {
    expect(guardFeedback("In 3(b) add more detail.", { field: "point" }).text).toBe("");
  });
  it("drops a retry that repeats the question and keeps a new one", () => {
    expect(guardFeedback("Calculate the moment.", { field: "retry", original: "Calculate the moment." }).text).toBe("");
    expect(guardFeedback("A 12 N force acts 2 m from a pivot. Calculate the moment.", { field: "retry", original: "A 30 N force acts 0.5 m from a pivot. Calculate the moment." }).text).toMatch(/^A 12 N/);
  });
  it("leaves good feedback exactly as it was", () => {
    const t = "You gave the number without its unit. Write Nm after 15.";
    expect(guardFeedback(t)).toEqual({ text: t, issues: [] });
  });
});
