import { describe, expect, it } from "vitest";
import { FEEDBACK_WRITING, feedbackWritingText, tidyFeedback } from "./feedback-style";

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
