import { describe, expect, it } from "vitest";
import { breakdownLines, chooseFeedbackQuestions, feedbackLimit, feedbackParts, feedbackPriority, feedbackStyle, feedbackTier, needsBreakdown, practiceFor, rankFeedbackQuestions, readBreakdown, retryTargets } from "./feedback-tailoring";

const q = (number: string, max_marks: number, marks: number, type: string | null, order: number) => ({ number, max_marks, marks, type, order });

const paper = [
  q("1", 1, 0, "multiple_choice", 0),
  q("2", 2, 1, "calculation", 1),
  q("3", 4, 1, "short", 2),
  q("4", 1, 1, "short", 3),
  q("5", 6, 3, "extended", 4),
  q("6", 1, 0, "short", 5),
  q("7", 3, 0, "short", 6),
];
const numbers = (xs: { number: string }[]) => xs.map((x) => x.number);

describe("which questions get feedback", () => {
  it("never chooses a question at full marks", () => {
    expect(numbers(chooseFeedbackQuestions(paper, null, "paper_order"))).toEqual(["1", "2", "3", "5", "6", "7"]);
  });

  it("puts 6-markers first, then longer written answers, and returns them in paper order", () => {
    expect(numbers(chooseFeedbackQuestions(paper, 3, "long_first"))).toEqual(["3", "5", "7"]);
  });

  it("ranks longer written answers by marks lost", () => {
    expect(numbers(chooseFeedbackQuestions(paper, 2, "long_first"))).toEqual(["3", "5"]);
  });

  it("can rank by marks lost instead, breaking ties by length and then paper order", () => {
    expect(numbers(chooseFeedbackQuestions(paper, 1, "most_lost"))).toEqual(["5"]);
    expect(numbers(chooseFeedbackQuestions(paper, 2, "most_lost"))).toEqual(["3", "5"]);
    expect(numbers(chooseFeedbackQuestions([q("1", 2, 0, "short", 0), q("2", 6, 5, "extended", 1)], 1, "most_lost"))).toEqual(["1"]);
  });

  it("can keep the first questions on the paper", () => {
    expect(numbers(chooseFeedbackQuestions(paper, 2, "paper_order"))).toEqual(["1", "2"]);
  });

  it("leaves multiple choice to last when ranking by length", () => {
    expect(numbers(chooseFeedbackQuestions(paper, 5, "long_first"))).toEqual(["2", "3", "5", "6", "7"]);
  });

  it("treats a 6-mark question as extended even if it was not typed so", () => {
    expect(feedbackTier({ max_marks: 6, type: "short" })).toBe(0);
    expect(feedbackTier({ max_marks: 3, type: "short" })).toBe(1);
    expect(feedbackTier({ max_marks: 3, type: "calculation" })).toBe(2);
    expect(feedbackTier({ max_marks: 2, type: "graph_diagram" })).toBe(3);
    expect(feedbackTier({ max_marks: 1, type: "multiple_choice" })).toBe(4);
  });
});

describe("assessment settings", () => {
  it("reads stored parts in a fixed order and drops unknown ones", () => {
    expect(feedbackParts(["practice", "missed", "nonsense"])).toEqual(["missed", "practice"]);
    expect(feedbackParts(null)).toEqual(["missed", "keyword", "model_answer", "practice"]);
    expect(feedbackParts([])).toEqual([]);
  });
  it("keeps the limit in range, with null meaning no limit", () => {
    expect(feedbackLimit(null)).toBeNull();
    expect(feedbackLimit(0)).toBe(1);
    expect(feedbackLimit(500)).toBe(50);
  });
  it("falls back to longest answers first", () => {
    expect(feedbackPriority("most_lost")).toBe("most_lost");
    expect(feedbackPriority("other")).toBe("long_first");
  });
});

describe("question breakdown", () => {
  const stored = { steps: ["Find the amount used", "Divide by the time."], model_answer: "Amount of reactant used ÷ time", mistake: "Dividing time by amount.", practice_question: "10 g is used in 5 s. What is the rate?", practice_answer: "2 g/s" };

  it("prints only the parts ticked, never the practice answer", () => {
    const lines = breakdownLines(stored, ["missed", "model_answer", "practice"]);
    expect(lines).toEqual(["Model answer: Amount of reactant used ÷ time", "Try this: 10 g is used in 5 s. What is the rate?"]);
    expect(lines.join(" ")).not.toContain("2 g/s");
  });

  it("joins the steps into one paragraph", () => {
    expect(breakdownLines(stored, ["steps"])).toEqual(["How to answer it: Find the amount used. Divide by the time."]);
  });

  it("prints nothing for a missing or unreadable breakdown", () => {
    expect(breakdownLines(null, ["model_answer"])).toEqual([]);
    expect(breakdownLines({ steps: "not a list" }, ["steps"])).toEqual([]);
    expect(readBreakdown({})).toMatchObject({ steps: [], model_answer: "", edited: false });
  });

  it("needs a breakdown only when a breakdown part is ticked", () => {
    expect(needsBreakdown(null, ["missed", "keyword"])).toBe(false);
    expect(needsBreakdown(null, ["model_answer"])).toBe(true);
    expect(needsBreakdown(stored, ["model_answer"])).toBe(false);
  });
});

describe("hint or fix", () => {
  it("is always fix with hints off", () => {
    expect(feedbackStyle(3, 4, false)).toBe("fix");
  });
  it("hints when exactly one mark was lost, a 1-mark question scored 0 included", () => {
    expect(feedbackStyle(3, 4, true)).toBe("hint");
    expect(feedbackStyle(0, 1, true)).toBe("hint");
    expect(feedbackStyle(1, 2, true)).toBe("hint");
  });
  it("hints when less than half the marks were lost", () => {
    expect(feedbackStyle(4, 6, true)).toBe("hint");
  });
  it("fixes when half or more were lost", () => {
    expect(feedbackStyle(3, 6, true)).toBe("fix");
    expect(feedbackStyle(0, 3, true)).toBe("fix");
  });
  it("has nothing to hint at full marks", () => {
    expect(feedbackStyle(2, 2, true)).toBe("fix");
  });
  it("keeps hint out of the default parts", () => {
    expect(feedbackParts(null)).not.toContain("hint");
    expect(feedbackParts(["missed", "hint"])).toEqual(["missed", "hint"]);
  });
});

describe("retry questions", () => {
  it("go to the top two chosen questions in the teacher's priority", () => {
    const chosen = chooseFeedbackQuestions(paper, 4, "long_first");
    expect(numbers(retryTargets(chosen, "long_first"))).toEqual(["5", "3"]);
    expect(numbers(retryTargets(chosen, "most_lost"))).toEqual(["5", "3"]);
    expect(numbers(retryTargets(chosen, "paper_order"))).toEqual(["2", "3"]);
  });
  it("can be capped", () => {
    expect(retryTargets(paper, "most_lost", 1)).toHaveLength(1);
    expect(retryTargets(paper, "most_lost", 0)).toEqual([]);
  });
  it("ranking keeps only questions that lost marks", () => {
    expect(numbers(rankFeedbackQuestions(paper, "paper_order"))).not.toContain("4");
  });
  it("prefer the student's own retry over the paper's practice question", () => {
    const b = { steps: [], model_answer: "", mistake: "", practice_question: "Paper practice?", practice_answer: "x" };
    expect(practiceFor("Your own retry?", b)).toBe("Your own retry?");
    expect(practiceFor("  ", b)).toBe("Paper practice?");
    expect(practiceFor(null, null)).toBe("");
  });
});
