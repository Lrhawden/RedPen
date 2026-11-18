import { describe, expect, it } from "vitest";
import { fakeAdmin } from "@/test/fake-admin";
import { NO_INK_REASON } from "../answer-rows";
import { restoreMissingAnswers } from "./script-answers.server";
import type { Admin } from "./types";

const QUESTIONS = ["q1", "q2", "q3"].map((id) => ({ id, paper_id: "p" }));

function setup(answers: Record<string, unknown>[], crops: Record<string, unknown>[] = []) {
  return fakeAdmin({
    scripts: [{ id: "s", teacher_id: "t", assessments: { paper_id: "p" } }],
    questions: QUESTIONS, answers, answer_crops: crops, passes: [],
  });
}
const restore = (admin: ReturnType<typeof setup>) => restoreMissingAnswers(admin as unknown as Admin, "s");

describe("putting back a script's answer rows", () => {
  it("adds a pending row for every question that has none, each with the same fields", async () => {
    const admin = setup([]);
    expect(await restore(admin)).toBe(3);
    const rows = admin.tables["answers"]!;
    expect(rows.map((r) => r["question_id"])).toEqual(["q1", "q2", "q3"]);
    for (const r of rows) expect(r).toMatchObject({ teacher_id: "t", script_id: "s", transcription: "", reading_status: "pending", marks: null, verdict: null });
    expect(new Set(rows.map((r) => Object.keys(r).sort().join()))).toHaveProperty("size", 1);
  });

  it("leaves the rows a script already has alone", async () => {
    const admin = setup([{ id: "a1", script_id: "s", question_id: "q1", transcription: "kept", reading_status: "single" }]);
    expect(await restore(admin)).toBe(2);
    expect(admin.tables["answers"]).toHaveLength(3);
    expect(admin.tables["answers"]![0]).toMatchObject({ id: "a1", transcription: "kept", reading_status: "single" });
    expect(await restore(admin)).toBe(0);
    expect(admin.tables["answers"]).toHaveLength(3);
  });

  it("files an answer as blank when every image of it showed no new ink, as split confirmation does", async () => {
    const admin = setup([], [
      { script_id: "s", question_id: "q1", flags: ["auto_blank"] },
      { script_id: "s", question_id: "q2", flags: ["auto_blank"] }, { script_id: "s", question_id: "q2", flags: [] },
    ]);
    await restore(admin);
    const byQuestion = Object.fromEntries(admin.tables["answers"]!.map((r) => [r["question_id"], r]));
    expect(byQuestion["q1"]).toMatchObject({ reading_status: "blank_auto", marks: 0, exam_marks: 0, verdict: "unattempted", reason: NO_INK_REASON });
    expect(byQuestion["q2"]).toMatchObject({ reading_status: "pending" });
    expect(byQuestion["q3"]).toMatchObject({ reading_status: "pending" });
    expect(admin.tables["passes"]).toEqual([expect.objectContaining({ answer_id: byQuestion["q1"]!["id"], role: "Rule", marks: 0, reason: NO_INK_REASON })]);
  });

  it("does nothing for a script it cannot find", async () => {
    const admin = fakeAdmin({ scripts: [], questions: QUESTIONS, answers: [], answer_crops: [], passes: [] });
    expect(await restoreMissingAnswers(admin as unknown as Admin, "s")).toBe(0);
    expect(admin.tables["answers"]).toHaveLength(0);
  });
});
