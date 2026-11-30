import { describe, expect, it } from "vitest";
import { classSummary, clipped, missingExplainers, rag, share, skillOf, studentSummary, tryAgainPlan, type CAnswer, type CQuestion, type CScript } from "./concise";

const q = (number: string, max_marks: number, topic: string, question_text = "State the answer.", type = "short", breakdown?: unknown): CQuestion => ({ id: number, number, max_marks, topic, type, question_text, breakdown });
const a = (question_id: string, marks: number, extra: Partial<CAnswer> = {}): CAnswer => ({ question_id, marks, teacher_marks: null, feedback: "", keyword: "", ...extra });
const questions = [
  q("1", 2, "Light", "Explain why the ball looks blue."),
  q("2", 1, "Light"),
  q("3", 2, "Forces", "Calculate the moment.", "calculation", { steps: [], model_answer: "", mistake: "", practice_question: "A 30 N force acts 0.5 m from a pivot. Calculate the moment.", practice_answer: "15 Nm" }),
  q("4", 1, "Forces"),
];
const scripts: CScript[] = [
  { name: "Ann", answers: [a("1", 2), a("2", 1), a("3", 2), a("4", 1)] },
  { name: "Ben", answers: [a("1", 0, { feedback: "Say white reflects all colours.", keyword: "reflects" }), a("2", 0), a("3", 1, { feedback: "Give the unit Nm.", keyword: "Nm" }), a("4", 1)] },
  { name: "Cal", answers: [a("1", 1, { feedback: "Add the second point." }), a("2", 0, { feedback: "It is red.", teacher_marks: 1 }), a("3", 2), a("4", 0)] },
];

describe("skillOf", () => {
  it("reads the skill from the type and the command words", () => {
    expect(skillOf({ type: "calculation", question_text: "What is the moment?" })).toBe("Calculate");
    expect(skillOf({ type: "graph_diagram", question_text: "Continue the ray." })).toBe("Diagram or graph");
    expect(skillOf({ type: "short", question_text: "How can you tell this from the table?" })).toBe("Explain");
    expect(skillOf({ type: "short", question_text: "Suggest what Q could be." })).toBe("Apply");
    expect(skillOf({ type: "short", question_text: "Name the element with the symbol H." })).toBe("Recall");
  });
  it("does not read a command word out of a tick-box option", () => {
    expect(skillOf({ type: "multiple_choice", question_text: "Which is a hinge joint?\nOptions: 1 Explain | 2 Why" })).toBe("Recall");
  });
});

describe("studentSummary", () => {
  const ben = studentSummary(scripts[1]!, questions, scripts);
  it("totals the student and the class", () => {
    expect([ben.total, ben.max, ben.pct]).toEqual([2, 6, 33]);
    expect(ben.classMean).toBeCloseTo((6 + 2 + 4) / 3);
  });
  it("counts a teacher's mark first", () => {
    expect(studentSummary(scripts[2]!, questions, scripts).total).toBe(4);
  });
  it("groups marks by topic with the class average beside them", () => {
    expect(ben.topics.map((t) => [t.name, t.max, t.you])).toEqual([["Light", 3, 0], ["Forces", 3, 2]]);
    expect(ben.topics[0]!.classAvg).toBeCloseTo((3 + 0 + 2) / 3);
  });
  it("groups marks by skill in a fixed order", () => {
    expect(ben.skills.map((s) => s.name)).toEqual(["Recall", "Explain", "Calculate"]);
  });
  it("names the weakest topic to revise first", () => {
    expect(ben.reviseFirst?.name).toBe("Light");
    expect(studentSummary(scripts[0]!, questions, scripts).reviseFirst).toBeNull();
  });
  it("lists every question with the student's mark and the class average", () => {
    expect(ben.questions.map((x) => x.mark)).toEqual([0, 0, 1, 1]);
    expect(ben.questions[0]!.classAvg).toBeCloseTo(1);
  });
  it("picks the questions to fix from those with feedback, with the practice question", () => {
    expect(ben.fixes.map((f) => f.number)).toEqual(["1", "3"]);
    expect(ben.fixes[0]).toMatchObject({ mark: 0, max: 2, todo: "Say white reflects all colours.", keywords: "reflects", practice: "" });
    expect(ben.fixes[1]!.practice).toContain("30 N");
    expect(ben.fixes[1]).toMatchObject({ id: "3", practiceAnswer: "15 Nm" });
  });
  it("prints the student's own retry question in place of the paper's practice question", () => {
    const ben2 = { ...scripts[1]!, answers: scripts[1]!.answers.map((a) => (a.question_id === "3" ? { ...a, retry: "A 12 N force acts 2 m from a pivot. Calculate the moment." } : a)) };
    expect(studentSummary(ben2, questions, scripts).fixes[1]!.practice).toBe("A 12 N force acts 2 m from a pivot. Calculate the moment.");
  });
  it("gives no fix for a question the teacher gave full marks", () => {
    expect(studentSummary(scripts[2]!, questions, scripts).fixes.map((f) => f.number)).toEqual(["1"]);
  });
  it("keeps to three fixes, the chosen feedback questions first", () => {
    const many = [q("1", 1, "T"), q("2", 3, "T"), q("3", 2, "T"), q("4", 2, "T"), q("5", 1, "T")];
    const s: CScript = { name: "Dee", answers: [a("1", 0, { feedback: "f", feedback_selected: true }), a("2", 0, { feedback: "f" }), a("3", 0, { feedback: "f" }), a("4", 0, { feedback: "f" }), a("5", 0, { feedback: "f" })] };
    expect(studentSummary(s, many, [s]).fixes.map((f) => f.number)).toEqual(["1", "2", "3"]);
  });
});

describe("classSummary", () => {
  const cls = classSummary(questions, scripts, new Map([["2", { errors: "Gave blue.", teaching: "Filters absorb." }]]));
  it("gives the headline figures", () => {
    expect([cls.scripts, cls.max, cls.median, cls.highest, cls.lowest]).toEqual([3, 6, 4, 6, 2]);
    expect(cls.meanPct).toBe(67);
  });
  it("orders the grid by total", () => {
    expect(cls.grid.map((g) => g.name)).toEqual(["Ann", "Cal", "Ben"]);
    expect(cls.grid[2]!.marks).toEqual([0, 0, 1, 1]);
  });
  it("names the students below half marks in each topic, weakest topic first", () => {
    expect(cls.topics.map((t) => [t.name, t.below])).toEqual([["Light", ["Ben"]], ["Forces", []]]);
  });
  it("lists the questions to go over with who lost marks and the report's words", () => {
    expect(cls.goOver).toEqual([]);
    const weak = classSummary(questions, scripts.slice(1), new Map([["2", { errors: "Gave blue.", teaching: "Filters absorb." }]]));
    expect(weak.goOver.map((g) => g.number)).toEqual(["1"]);
    expect(weak.goOver[0]).toMatchObject({ full: 0, answered: 2, lost: ["Ben", "Cal"], everyone: true });
  });
  it("lists the questions everyone got right", () => {
    expect(classSummary(questions, [scripts[0]!]).secure).toEqual(["1", "2", "3", "4"]);
    expect(cls.secure).toEqual([]);
  });
});

describe("rag and share", () => {
  it("colours by percentage", () => {
    expect([rag(39), rag(40), rag(69), rag(70)]).toEqual(["red", "amber", "amber", "green"]);
  });
  it("uses counts for a small class and percentages for a larger one", () => {
    expect(share(1, 5)).toBe("1 of 5");
    expect(share(6, 30)).toBe("20%");
  });
});

describe("clipped", () => {
  const w = (x: string) => x.length;
  it("keeps text that fits", () => {
    expect(clipped("Joints", 10, w)).toBe("Joints");
  });
  it("cuts at a word with an ellipsis", () => {
    expect(clipped("Elements, mixtures and compounds", 20, w)).toBe("Elements, mixtures…");
  });
  it("cuts a single long word", () => {
    expect(clipped("Photosynthesis", 6, w)).toBe("Photo…");
  });
});

describe("tryAgainPlan", () => {
  const bd = (n: string, extra: Record<string, unknown> = {}) => ({ steps: [], model_answer: "", mistake: "", practice_question: `Practise ${n}`, practice_answer: `Answer ${n}`, explainer: `Short ${n}`, explainer_deep: `Deep ${n}`, practice_starter: `Start ${n}...`, question_starter: `Begin ${n}...`, key_words: [`kw${n}`], mark_points: [`Point ${n} (1)`], ...extra });
  const qs = [
    q("1", 2, "A", "x", "short", bd("1")),
    q("2", 3, "B", "x", "short", bd("2")),
    q("3", 6, "C", "x", "extended", bd("3")),
    q("4", 1, "D", "x", "short", bd("4")),
    q("5", 2, "E", "x", "short"),
  ];
  const fb = { feedback: "Do this." };
  const amy: CScript = { name: "Amy", answers: [a("1", 1, fb), a("2", 1, fb), a("3", 2, fb), a("4", 1), a("5", 2)] };
  const bo: CScript = { name: "Bo", answers: [a("1", 2), a("2", 3), a("3", 6), a("4", 0, fb), a("5", 2)] };
  const cy: CScript = { name: "Cy", answers: [a("1", 2), a("2", 3), a("3", 6), a("4", 1), a("5", 2)] };
  const all = [amy, bo, cy];
  const plan = (s: CScript) => tryAgainPlan(s, qs, all, studentSummary(s, qs, all).fixes);

  it("reprints the fix with most marks lost, its practice question last with the deep explainer", () => {
    const p = plan(amy);
    expect(p.test).toMatchObject({ id: "3", mark: 2, max: 6, starter: "Begin 3...", keyWords: ["kw3"] });
    expect(p.items.map((i) => [i.number, i.deep, i.stretch])).toEqual([["1", false, false], ["2", false, false], ["3", true, false]]);
    expect(p.items[2]!.explainer).toBe("Deep 3");
    expect(p.items[0]!.explainer).toBe("Short 1");
  });
  it("tops up with the questions the class found hardest", () => {
    const p = plan(bo);
    expect(p.test!.id).toBe("4");
    expect(p.items.map((i) => [i.number, i.stretch])).toEqual([["3", true], ["2", true], ["4", false]]);
  });
  it("gives a full-marks student stretch questions and the hardest question", () => {
    const p = plan(cy);
    expect(p.items).toHaveLength(3);
    expect(p.items.every((i) => i.stretch)).toBe(true);
    expect(p.test!.id).toBe(p.items[2]!.id);
  });
  it("skips questions with no practice question and collects a key word bank", () => {
    expect(plan(amy).items.some((i) => i.id === "5")).toBe(false);
    expect(plan(amy).keyWords).toEqual(["kw3", "kw1", "kw2"]);
  });
  it("names the questions still missing explainers", () => {
    const old = [...qs.slice(0, 4), q("5", 2, "E", "x", "short", { steps: [], model_answer: "", mistake: "", practice_question: "P", practice_answer: "" })];
    expect(missingExplainers(["1", "5"], old)).toEqual(["5"]);
    const noPoints = [q("6", 2, "E", "x", "short", { ...qs[0]!.breakdown as object, explainer: "E", mark_points: [] })];
    expect(missingExplainers(["6"], noPoints)).toEqual(["6"]);
  });
});
