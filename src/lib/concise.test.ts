import { describe, expect, it } from "vitest";
import { classSummary, clipped, extensionPlan, statusOf, weakestFirst, markShade, missingSheetParts, pctShade, rag, share, skillOf, studentSummary, type CAnswer, type CQuestion, type CScript } from "./concise";

const q = (number: string, max_marks: number, topic: string, question_text = "State the answer.", type = "short", breakdown?: unknown): CQuestion => ({ id: number, number, max_marks, topic, type, question_text, breakdown });
const a = (question_id: string, marks: number, extra: Partial<CAnswer> = {}): CAnswer => ({ question_id, marks, teacher_marks: null, feedback: "", keyword: "", ...extra });
const questions = [
  q("1", 2, "Light", "Explain why the ball looks blue."),
  q("2", 1, "Light"),
  q("3", 2, "Forces", "Calculate the moment.", "calculation", { steps: ["Write the equation. ", "Put the numbers in."], model_answer: "moment = 20 × 0.4 = 8 Nm (2)", mistake: "Leaving out the unit.", explainer: "A moment is a turning effect.", key_facts: ["Moment: force × distance from the pivot"] }),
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
  it("names the strongest topic, and gives each topic a word and an order, weakest first", () => {
    expect(ben.strongest).toMatchObject({ name: "Forces", you: 2, max: 3 });
    expect(studentSummary(scripts[0]!, questions, scripts).reviseFirst).toBeNull();
    expect([statusOf(39), statusOf(40), statusOf(69), statusOf(70)]).toEqual(["Building", "Developing", "Developing", "Secure"]);
    expect(weakestFirst(ben.topics).map((t) => t.name)).toEqual(["Light", "Forces"]);
  });
  it("names the weakest topic to revise first", () => {
    expect(ben.reviseFirst?.name).toBe("Light");
    expect(studentSummary(scripts[0]!, questions, scripts).reviseFirst).toBeNull();
  });
  it("lists every question with the student's mark and the class average", () => {
    expect(ben.questions.map((x) => x.mark)).toEqual([0, 0, 1, 1]);
    expect(ben.questions[0]!.classAvg).toBeCloseTo(1);
  });
  it("explains questions that lost marks and have feedback, with the paper's breakdown of each", () => {
    expect(ben.fixes.map((f) => f.number)).toEqual(["1", "3"]);
    expect(ben.fixes[0]).toMatchObject({ mark: 0, max: 2, topic: "Light", todo: "Say white reflects all colours.", keywords: "reflects", explainer: "", steps: [], keyFacts: [] });
    expect(ben.fixes[1]).toMatchObject({ id: "3", topic: "Forces", explainer: "A moment is a turning effect.", steps: ["Write the equation.", "Put the numbers in."], keyFacts: ["Moment: force × distance from the pivot"], mistake: "Leaving out the unit.", modelAnswer: "moment = 20 × 0.4 = 8 Nm (2)" });
  });
  it("gives no fix for a question the teacher gave full marks", () => {
    expect(studentSummary(scripts[2]!, questions, scripts).fixes.map((f) => f.number)).toEqual(["1"]);
  });
  it("keeps to two explained questions, the chosen feedback questions first", () => {
    const many = [q("1", 1, "T"), q("2", 3, "T"), q("3", 2, "T"), q("4", 2, "T"), q("5", 1, "T")];
    const s: CScript = { name: "Dee", answers: [a("1", 0, { feedback: "f", feedback_selected: true }), a("2", 0, { feedback: "f" }), a("3", 0, { feedback: "f" }), a("4", 0, { feedback: "f" }), a("5", 0, { feedback: "f" })] };
    expect(studentSummary(s, many, [s]).fixes.map((f) => f.number)).toEqual(["1", "2"]);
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
  it("shades a student's own marks green only: all, some, none", () => {
    expect([markShade(2, 2), markShade(1, 2), markShade(0, 2), markShade(0, 0)]).toEqual(["full", "part", "none", "none"]);
    expect([pctShade(39), pctShade(40), pctShade(69), pctShade(70)]).toEqual(["none", "part", "part", "full"]);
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

describe("extensionPlan", () => {
  const bd = (n: string, extra: Record<string, unknown> = {}) => ({ explainer: `Idea ${n}`, extension_questions: [`Recall ${n}`, `Same ${n}`, `Apply ${n}`, `Stretch ${n}`], extension_answers: [`r${n}`, `s${n}`, `a${n}`, `t${n}`], ...extra });
  const qs = [
    q("1", 2, "A", "x", "short", bd("1")),
    q("2", 3, "B", "x", "short", bd("2")),
    q("3", 6, "C", "x", "extended", bd("3")),
    q("4", 1, "D", "x", "short", bd("4")),
    q("5", 2, "E", "x", "short"),
  ];
  const fb = { feedback: "Do this." };
  const amy: CScript = { name: "Amy", answers: [a("1", 1, fb), a("2", 1, fb), a("3", 2, fb), a("4", 1), a("5", 2)] };
  const bo: CScript = { name: "Bo", answers: [a("1", 1), a("2", 3), a("3", 6), a("4", 0, fb), a("5", 2)] };
  const cy: CScript = { name: "Cy", answers: [a("1", 2), a("2", 3), a("3", 6), a("4", 1), a("5", 2)] };
  const all = [amy, bo, cy];
  const plan = (s: CScript, count?: number) => extensionPlan(s, qs, all, studentSummary(s, qs, all).fixes, count);

  it("asks the full ladder on each question explained on the front, in paper order", () => {
    const p = plan(amy);
    expect(p.map((b) => [b.number, b.topic, b.stretch])).toEqual([["2", "B", false], ["3", "C", false]]);
    expect(p[0]!.items).toEqual([{ question: "Recall 2", answer: "r2" }, { question: "Same 2", answer: "s2" }, { question: "Apply 2", answer: "a2" }, { question: "Stretch 2", answer: "t2" }]);
  });
  it("keeps the harder steps when the teacher asks for fewer", () => {
    expect(plan(amy, 2)[0]!.items.map((i) => i.question)).toEqual(["Apply 2", "Stretch 2"]);
    expect(plan(amy, 1)[1]!.items.map((i) => i.answer)).toEqual(["a3"]);
  });
  it("tops up with the questions the class found hardest, those the student got right first", () => {
    // Bo has one question explained (4). The class found 3 hardest, then 2, then 1; Bo lost a mark on 1, and got 3 right.
    expect(plan(bo).map((b) => [b.number, b.stretch])).toEqual([["4", false], ["3", true]]);
    const bo2: CScript = { ...bo, answers: bo.answers.map((x) => (x.question_id === "3" ? { ...x, marks: 5 } : x)) };
    expect(extensionPlan(bo2, qs, [amy, bo2, cy], studentSummary(bo2, qs, [amy, bo2, cy]).fixes).map((b) => b.number)).toEqual(["4", "2"]);
  });
  it("gives a full-marks student two stretch questions", () => {
    const p = plan(cy);
    expect(p).toHaveLength(2);
    expect(p.every((b) => b.stretch)).toBe(true);
  });
  it("skips a question with no extension questions written", () => {
    const eve: CScript = { name: "Eve", answers: [a("1", 2), a("2", 3), a("3", 6), a("4", 1), a("5", 0, fb)] };
    expect(extensionPlan(eve, qs, [...all, eve], studentSummary(eve, qs, [...all, eve]).fixes).some((b) => b.id === "5")).toBe(false);
  });
  it("names the questions whose breakdown still lacks what the sheet prints", () => {
    const old = [...qs.slice(0, 4), q("5", 2, "E", "x", "short", { steps: ["s"], model_answer: "m", explainer: "An older breakdown" })];
    expect(missingSheetParts(old.map((x) => x.id), old)).toEqual(["5"]);
    expect(missingSheetParts(["1", "5"], qs)).toEqual(["5"]);
  });
});
