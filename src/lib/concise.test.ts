import { describe, expect, it } from "vitest";
import { classSummary, clipped, rag, share, skillOf, studentSummary, type CAnswer, type CQuestion, type CScript } from "./concise";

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
