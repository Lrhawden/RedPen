import { describe, expect, it } from "vitest";
import { isExtendedAnswer, isFixedShortAnswer, markersFor, markingDepth, questionDepth, readsOnce } from "./question-depth";

const q = (type: string | null, max_marks: number, mark_scheme = "") => ({ type, max_marks, mark_scheme });

describe("a mark scheme that is only the answer", () => {
  it.each(["gas (1)", "solid (1 mark)", "B-C (1)", "three/3 (1)", "carbon dioxide / CO2 [1]", "evaporation or boiling (1)", "gas."])("accepts %s", (text) => {
    expect(isFixedShortAnswer(text)).toBe(true);
  });
  it.each([
    "",
    "The ink is insoluble/does not dissolve in the solvent (1)",
    "Any one from:\n● costly (1)\n● slow (1)",
    "gas (1)\nallow vapour",
    "a / b / c / d / e (1)",
    "● gas (1)",
  ])("rejects %s", (text) => {
    expect(isFixedShortAnswer(text)).toBe(false);
  });
});

describe("the depth a question calls for", () => {
  it("treats every multiple-choice question as simple", () => expect(questionDepth(q("multiple_choice", 1, "C sand and water (1)"))).toBe("simple"));
  it("treats a one-mark, one-word answer as simple", () => expect(questionDepth(q("short", 1, "gas (1)"))).toBe("simple"));
  it("keeps a one-mark answer that needs a sentence ordinary", () => expect(questionDepth(q("short", 1, "The ink does not dissolve in the solvent (1)"))).toBe("ordinary"));
  it("keeps a short answer worth more than one mark ordinary", () => expect(questionDepth(q("short", 2, "gas (1)"))).toBe("ordinary"));
  it("keeps calculations and diagrams ordinary even at one mark", () => {
    expect(questionDepth(q("calculation", 1, "0.67 (1)"))).toBe("ordinary");
    expect(questionDepth(q("graph_diagram", 1, "line drawn (1)"))).toBe("ordinary");
  });
  it("treats typed extended answers and anything worth six marks as extended", () => {
    expect(questionDepth(q("extended", 4))).toBe("extended");
    expect(questionDepth(q("short", 6))).toBe("extended");
    expect(isExtendedAnswer(q("short", 5))).toBe(false);
  });
});

describe("the depth an answer is marked at", () => {
  const tick = q("multiple_choice", 1, "C (1)");
  it.each(["agree", "single", "teacher"])("keeps a simple question simple when its reading is %s", (status) => expect(markingDepth(tick, status)).toBe("simple"));
  it.each(["unclear", "differ", "illegible"])("gives a simple question a second marker when its reading is %s", (status) => expect(markingDepth(tick, status)).toBe("ordinary"));
  it("never lowers an extended answer", () => expect(markingDepth(q("extended", 6), "agree")).toBe("extended"));
});

describe("questions read once", () => {
  it("covers tick boxes and one-mark written answers without looking at the mark scheme", () => {
    expect(readsOnce({ type: "multiple_choice", max_marks: 1 })).toBe(true);
    expect(readsOnce({ type: "short", max_marks: 1 })).toBe(true);
  });
  it("excludes longer, numerical and extended answers", () => {
    expect(readsOnce({ type: "short", max_marks: 2 })).toBe(false);
    expect(readsOnce({ type: "calculation", max_marks: 1 })).toBe(false);
    expect(readsOnce({ type: "multiple_choice", max_marks: 6 })).toBe(false);
  });
});

describe("markers per depth", () => {
  it("gives a simple answer one marker", () => expect(markersFor("simple")).toEqual(["Strict"]));
  it("gives an ordinary answer two, and a third only when they leave it unresolved", () => {
    expect(markersFor("ordinary")).toEqual(["Strict", "Meaning"]);
    expect(markersFor("ordinary", true)).toEqual(["Strict", "Meaning", "Sceptic"]);
  });
  it("gives an extended answer all three every time", () => expect(markersFor("extended")).toEqual(["Strict", "Meaning", "Sceptic"]));
});
