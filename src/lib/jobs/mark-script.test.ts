import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE } from "../ai/models";
import { fakeAdmin } from "@/test/fake-admin";
import type { JobContext } from "./types";

interface Call { role: string; model: string; effort?: string; numbers: string[]; opening: string; cached: boolean }
const calls: Call[] = [];
/** What each marker says, by question number. Anything not listed gets full agreement on 1 mark. */
const says: Record<string, Record<string, number>> = {
  "4": { Strict: 2, Meaning: 1 },
  "6": { "Strict extended": 3, "Meaning extended": 3, Sceptic: 3 },
};

vi.mock("../ai/call-model.server", () => ({
  callModel: async () => ({ questions: [], www: [], ebi: [] }),
  callModelMeta: async (args: { role: string; model: string; effort?: string; parts: { type: string; text?: string; cache?: boolean }[] }) => {
    const closing = args.parts[1]?.text ?? "";
    const numbers = JSON.parse(closing.slice(closing.indexOf("["), closing.indexOf("]") + 1)) as string[];
    calls.push({ role: args.role, model: args.model, ...(args.effort ? { effort: args.effort } : {}), numbers, opening: args.parts[0]?.text ?? "", cached: !!args.parts[0]?.cache });
    return { model: args.model, data: { answers: numbers.map((number) => { const marks = says[number]?.[args.role] ?? 1; return { number, marks, exam_marks: marks, verdict: "partial", reason: "r", calc: null }; }) } };
  },
}));

import { markScript } from "./mark-script.server";

const question = (number: string, type: string, max_marks: number, mark_scheme: string) => ({ id: `q${number}`, paper_id: "p", number, order_index: Number(number), max_marks, type, question_text: "", mark_scheme });
const answer = (number: string, transcription: string, reading_status: string) => ({ id: `a${number}`, script_id: "s", question_id: `q${number}`, transcription, reading_status, reading_flags: [], teacher_marks: null, marks: null, exam_marks: null, reason: null, needs_review: false, calc_check: "na" });

function setup() {
  return fakeAdmin({
    scripts: [{ id: "s", teacher_id: "t", assessments: { paper_id: "p", papers: { board: "AQA" }, classes: { rigour: "standard" } } }],
    questions: [
      question("1", "multiple_choice", 1, "C (1)"),
      question("2", "short", 1, "gas (1)"),
      question("3", "short", 2, "Any two from:\n● one (1)\n● two (1)"),
      question("4", "short", 2, "Any two from:\n● one (1)\n● two (1)"),
      question("5", "multiple_choice", 1, "B (1)"),
      question("6", "extended", 6, "Levels of response."),
      question("7", "multiple_choice", 1, "A (1)"),
    ],
    answers: [
      answer("1", "[ticked box: A, with a scribble over C]", "single"),
      answer("2", "gas", "agree"),
      answer("3", "one and two", "agree"),
      answer("4", "one, perhaps two", "agree"),
      answer("5", "[ticked box: B]", "differ"),
      answer("6", "A long answer.", "agree"),
      answer("7", "[ticked box: A]", "single"),
    ],
    scheme_guidance: [], passes: [], answer_crops: [], ai_jobs: [],
  });
}
const job = { id: "j", script_id: "s", paper_id: "p", teacher_id: "t" } as JobContext["job"];
const run = (admin: ReturnType<typeof setup>) => markScript({ admin: admin as unknown as JobContext["admin"], job });
const call = (role: string) => calls.find((c) => c.role === role);
const finalAnswer = (admin: ReturnType<typeof setup>, number: string) => admin.tables["answers"]!.find((a) => a["id"] === `a${number}`)!;

describe("marking routes each answer by its question", () => {
  beforeEach(() => { calls.length = 0; });

  it("sends simple and ordinary answers to the cheapest marker, and extended answers to a stronger one", async () => {
    await run(setup());
    expect(call("Strict")).toMatchObject({ model: CLAUDE.haiku, numbers: ["1", "2", "3", "4", "5"] });
    expect(call("Strict extended")).toMatchObject({ model: CLAUDE.sonnet, numbers: ["6"], effort: "medium" });
  });

  it("gives the second marker only ordinary and extended answers, each on its own model", async () => {
    await run(setup());
    expect(call("Meaning")).toMatchObject({ model: CLAUDE.haiku, numbers: ["3", "4", "5"] });
    expect(call("Meaning extended")).toMatchObject({ model: CLAUDE.sonnet, numbers: ["6"] });
  });

  it("calls the Sceptic for every extended answer and for nothing else", async () => {
    await run(setup());
    expect(call("Sceptic")).toMatchObject({ model: CLAUDE.sonnet, numbers: ["6"], effort: "medium" });
    expect(calls).toHaveLength(5);
  });

  it("uses the strongest model for no marking request", async () => {
    await run(setup());
    expect(calls.map((c) => c.model)).not.toContain(CLAUDE.opus);
  });

  it("marks a cleanly read tick box by rule, with no AI request", async () => {
    const admin = setup();
    await run(admin);
    expect(calls.some((c) => c.numbers.includes("7"))).toBe(false);
    expect(finalAnswer(admin, "7")).toMatchObject({ marks: 1, agreement: "single" });
  });

  it("settles each answer from the markers it was given", async () => {
    const admin = setup();
    await run(admin);
    expect(finalAnswer(admin, "2")).toMatchObject({ marks: 1, agreement: "single", needs_review: false });
    expect(finalAnswer(admin, "3")).toMatchObject({ marks: 1, agreement: "unanimous" });
    expect(finalAnswer(admin, "6")).toMatchObject({ marks: 3, agreement: "unanimous" });
  });

  it("sends an ordinary answer the two markers disagree on straight to the referee", async () => {
    const admin = setup();
    await run(admin);
    expect(finalAnswer(admin, "4")["marks"]).toBeNull();
    expect(admin.tables["ai_jobs"]!.map((j) => j["kind"])).toEqual(["referee"]);
  });

  it("gives a tick box the readers disagreed on a second marker instead of trusting one, and flags it for the teacher", async () => {
    const admin = setup();
    await run(admin);
    expect(call("Meaning")!.numbers).toContain("5");
    expect(finalAnswer(admin, "5")).toMatchObject({ marks: 1, agreement: "unanimous", needs_review: true, review_reasons: ["readers disagree"] });
  });

  it("goes on to feedback with no referee when every pair of markers agrees", async () => {
    const admin = setup();
    admin.tables["questions"] = admin.tables["questions"]!.filter((q) => q["id"] !== "q4");
    admin.tables["answers"] = admin.tables["answers"]!.filter((a) => a["id"] !== "a4");
    await run(admin);
    expect(admin.tables["ai_jobs"]!.map((j) => j["kind"])).toEqual(["feedback"]);
  });

  it("opens every request with the same cached text, whichever marker and questions it is for", async () => {
    await run(setup());
    expect(new Set(calls.map((c) => c.opening)).size).toBe(1);
    expect(calls.every((c) => c.cached)).toBe(true);
  });

  it("does not ask a marker again for answers a previous attempt already saved", async () => {
    const admin = setup();
    await run(admin);
    calls.length = 0;
    await run(admin);
    expect(calls).toHaveLength(0);
  });

  it("flags every extended answer for the teacher, including one worth six marks that was typed as short", async () => {
    const admin = setup();
    admin.tables["questions"]!.find((q) => q["id"] === "q6")!["type"] = "short";
    await run(admin);
    expect(call("Strict extended")).toMatchObject({ numbers: ["6"] });
    expect(finalAnswer(admin, "6")).toMatchObject({ needs_review: true, review_reasons: ["6-mark question"] });
  });

  it("calls no extended-answer marker when the paper has no extended answer", async () => {
    const admin = setup();
    admin.tables["questions"] = admin.tables["questions"]!.filter((q) => q["id"] !== "q6");
    admin.tables["answers"] = admin.tables["answers"]!.filter((a) => a["id"] !== "a6");
    await run(admin);
    expect(call("Strict extended")).toBeUndefined();
    expect(call("Meaning extended")).toBeUndefined();
    expect(call("Sceptic")).toBeUndefined();
  });

  it("marks a tick box by the option chosen when the paper recorded its options, and tells the student the right one", async () => {
    const admin = setup();
    const q = admin.tables["questions"]!.find((x) => x["id"] === "q7")!;
    q["question_text"] = "In which part of a bone are blood cells produced?\nOptions: 1 Bone marrow | 2 Ends of bone | 3 Cartilage";
    q["mark_scheme"] = "Bone marrow (1)\nCorrect option: 1 Bone marrow";
    admin.tables["answers"]!.find((a) => a["id"] === "a7")!["transcription"] = "[chosen: 2 Ends of bone]";
    await run(admin);
    expect(calls.some((c) => c.numbers.includes("7"))).toBe(false);
    expect(finalAnswer(admin, "7")).toMatchObject({ marks: 0, verdict: "incorrect", reason: "Chose 2 Ends of bone. The correct option is 1 Bone marrow." });
  });

  it("leaves a reader's description saved as guidance out of what the markers are told", async () => {
    const admin = setup();
    admin.tables["scheme_guidance"] = [{ question_id: "q2", concept: "", accept: ["a gas", "[ticked box: second option shown]"], reject: ["[diagram: line drawn straight on]", "liquid"], keywords: [], approved: true }];
    await run(admin);
    const opening = calls[0]!.opening;
    expect(opening).toContain('"also_accept":["a gas"]');
    expect(opening).toContain('"do_not_accept":["liquid"]');
    expect(opening).not.toContain("second option shown");
  });

  it("tells every marker to mark a drawing from its image and never to guess a tick box", async () => {
    await run(setup());
    expect(calls[0]!.opening).toContain("where the caption and the image differ, the image is right");
    expect(calls[0]!.opening).toContain("Never guess which option a box belongs to");
  });

  it("tells the markers when the class is below GCSE", async () => {
    const admin = setup();
    (admin.tables["scripts"]![0]!["assessments"] as { classes: Record<string, unknown> }).classes["year_group"] = "8";
    await run(admin);
    expect(calls[0]!.opening).toContain("THIS CLASS: Year 8 (key stage 3)");
    calls.length = 0;
    await run(setup());
    expect(calls[0]!.opening).not.toContain("key stage 3");
  });
});
