import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAdmin } from "@/test/fake-admin";
import type { JobContext } from "./types";

/** The feedback job (mark-script.server.ts feedback()) with the model's reply scripted. */
const sent: { prompt: string; maxTokens?: number | undefined }[] = [];
let reply: unknown = { questions: [], www: [], ebi: [] };
vi.mock("../ai/call-model.server", () => ({
  callModel: async (args: { parts: { text?: string }[]; maxTokens?: number; schema: { parse: (v: unknown) => unknown } }) => {
    sent.push({ prompt: args.parts[0]?.text ?? "", maxTokens: args.maxTokens });
    return args.schema.parse(reply);
  },
  callModelMeta: async () => { throw new Error("not used"); },
}));

import { feedback } from "./mark-script.server";

const question = (number: string, type: string, max_marks: number, mark_scheme: string, question_text = "") => ({ id: `q${number}`, paper_id: "p", number, order_index: Number(number), max_marks, type, question_text, mark_scheme, topic: null });
const answer = (number: string, transcription: string, marks: number) => ({ id: `a${number}`, script_id: "s", question_id: `q${number}`, transcription, reading_status: "single", reading_flags: [], teacher_marks: null, teacher_marks_status: null, marks, exam_marks: marks, reason: "r", needs_review: false, calc_check: "na" });

function setup(parts: string[]) {
  return fakeAdmin({
    scripts: [{ id: "s", teacher_id: "t", students: { reading_age: null }, assessments: { paper_id: "p", marked_by_teacher: false, papers: { board: "AQA", title: "Physics", layout_mode: "template" }, classes: { rigour: "standard", reading_age: null }, feedback_parts: parts, feedback_limit: 5, feedback_priority: "long_first" } }],
    questions: [
      question("1", "short", 1, "tendon (1)", "Name the tissue that joins muscle to bone."),
      question("2", "calculation", 3, "moment = 30 × 0.5 (1)\n= 15 (1)\nNm (1)", "A 30 N force acts 0.5 m from a pivot. Calculate the moment."),
      question("3", "extended", 6, "Levels of response.", "Explain why the car stops."),
      question("4", "short", 2, "Any two from: one (1), two (1)"),
    ],
    answers: [answer("1", "ligament", 0), answer("2", "30 x 0.5 = 15", 2), answer("3", "It stops.", 1), answer("4", "one, two", 2)],
    scheme_guidance: [], script_feedback: [], ai_jobs: [], ai_calls: [],
  });
}
const job = { id: "j", script_id: "s", paper_id: "p", teacher_id: "t" } as JobContext["job"];
const run = (admin: ReturnType<typeof setup>) => feedback({ admin: admin as unknown as JobContext["admin"], job });
const row = (admin: ReturnType<typeof setup>, n: string) => admin.tables["answers"]!.find((a) => a["id"] === `a${n}`)!;

describe("the feedback job", () => {
  beforeEach(() => { sent.length = 0; });

  it("asks for a level on each question and a pattern-first ebi, in one request", async () => {
    reply = { questions: [], www: [], ebi: [] };
    await run(setup(["missed", "keyword", "practice"]));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.prompt).toContain('- level: "task"');
    expect(sent[0]!.prompt).toContain("Where two or more questions share the same process or exam_technique problem");
  });

  it("marks hint questions and retry questions in the student's items, worked out in code", async () => {
    reply = { questions: [], www: [], ebi: [] };
    await run(setup(["missed", "practice", "hint"]));
    const items = JSON.parse(sent[0]!.prompt.split("THIS STUDENT'S ANSWERS BELOW FULL EXAM MARKS\n")[1]!) as { number: string; style?: string; retry?: boolean }[];
    // 1 lost its only mark and 2 lost one of three: near misses. 3 lost five of six.
    expect(items.find((i) => i.number === "1")).toMatchObject({ style: "hint" });
    expect(items.find((i) => i.number === "2")).toMatchObject({ style: "hint" });
    expect(items.find((i) => i.number === "3")!.style).toBeUndefined();
    // Retries go to the top two in long_first order: the 6-marker, then the 3-mark calculation.
    expect(items.filter((i) => i.retry).map((i) => i.number)).toEqual(["2", "3"]);
  });

  it("leaves the hint and retry instructions out when those parts are not ticked", async () => {
    reply = { questions: [], www: [], ebi: [] };
    await run(setup(["missed"]));
    expect(sent[0]!.prompt).not.toContain('"style": "hint"');
    expect(sent[0]!.prompt).not.toContain("retry");
  });

  it("stores the level, guards the comment and the retry, and clears unchosen answers", async () => {
    reply = {
      questions: [
        { number: "1", level: "task", feedback: "You named a different tissue. The answer is tendon.", keyword: "" },
        { number: "2", level: "process", feedback: "Your answer is right but has no unit. Revise units.", keyword: "", retry: "A 30 N force acts 0.5 m from a pivot. Calculate the moment.", retry_answer: "15 Nm" },
        { number: "3", level: "exam_technique", feedback: "You described what happens. Explain why, using friction.", keyword: "friction", retry: "Explain why a bike slows down when the rider stops pedalling.", retry_answer: "Friction and air resistance act against its motion." },
      ],
      www: ["In 2 you multiplied the force by the distance.", "In 3(b) add more detail."],
      ebi: ["In 2 and 3 you left out part of the method. Write the unit every time."],
    };
    const admin = setup(["missed", "keyword", "practice", "hint"]);
    await run(admin);
    expect(row(admin, "1")).toMatchObject({ feedback: "You named a different tissue.", feedback_level: "task", feedback_selected: true, retry: "" });
    expect(row(admin, "2")).toMatchObject({ feedback: "Your answer is right but has no unit.", feedback_level: "process", retry: "", retry_answer: "" });
    expect(row(admin, "3")).toMatchObject({ feedback_level: "exam_technique", retry: "Explain why a bike slows down when the rider stops pedalling.", retry_answer: "Friction and air resistance act against its motion." });
    expect(row(admin, "4")).toMatchObject({ feedback: "", feedback_selected: false, feedback_level: null, retry: "" });
    expect(admin.tables["script_feedback"]![0]).toMatchObject({ www: "In 2 you multiplied the force by the distance.", ebi: "In 2 and 3 you left out part of the method. Write the unit every time." });
  });

  it("drops a level the model made up rather than failing", async () => {
    reply = { questions: [{ number: "3", level: "spelling", feedback: "You described what happens.", keyword: "" }], www: [], ebi: [] };
    const admin = setup(["missed"]);
    await run(admin);
    expect(row(admin, "3")["feedback_level"]).toBeNull();
  });
});
