import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE } from "../ai/models";
import { fakeAdmin } from "@/test/fake-admin";
import type { JobContext } from "./types";

interface Call { role: string; model: string; asked: string }
const calls: Call[] = [];
/** What the first reader reports for each question on the page. */
let firstRead: { number: string; text: string; legibility: string }[] = [];

vi.mock("../ai/call-model.server", () => ({
  callModelMeta: async (args: { role: string; model: string; parts: { type: string; text?: string }[] }) => {
    const asked = args.parts.map((p) => p.text ?? "").find((t) => t.startsWith("Locate and read only these questions")) ?? "";
    calls.push({ role: args.role, model: args.model, asked });
    const answers = firstRead.filter((r) => !asked || asked.includes(` ${r.number}`)).map((r) => ({ ...r, answer_area_visible: true, where: null }));
    return { model: args.model, data: { answers } };
  },
}));

import { readPage } from "./read-page.server";

const QUESTIONS = [
  { id: "q1", number: "1", order_index: 1, type: "multiple_choice", max_marks: 1 },
  { id: "q2", number: "2", order_index: 2, type: "short", max_marks: 1 },
  { id: "q3", number: "3", order_index: 3, type: "short", max_marks: 2 },
  { id: "q4", number: "4", order_index: 4, type: "calculation", max_marks: 2 },
  { id: "q5", number: "5", order_index: 5, type: "extended", max_marks: 6 },
];
const clear = (number: string, text: string) => ({ number, text, legibility: "clear" });

function setup() {
  return fakeAdmin({
    scripts: [{ id: "s", student_id: null, assessment_id: "a", assessments: { paper_id: "p", papers: { layout_mode: "whole_page" } } }],
    questions: QUESTIONS.map((q) => ({ ...q, paper_id: "p" })),
    answers: QUESTIONS.map((q) => ({ id: `a${q.number}`, script_id: "s", question_id: q.id, transcription_edited: false, reading_status: "pending" })),
    question_regions: [], passes: [], answer_crops: [],
  });
}
const job = { id: "j", script_id: "s", teacher_id: "t", payload: { top_path: "top.jpg", bottom_path: "bottom.jpg" } } as unknown as JobContext["job"];
const run = (admin: ReturnType<typeof setup>) => readPage({ admin: admin as unknown as JobContext["admin"], job });
const status = (admin: ReturnType<typeof setup>, number: string) => admin.tables["answers"]!.find((a) => a["id"] === `a${number}`)!["reading_status"];

describe("reading routes each page by the questions on it", () => {
  beforeEach(() => { calls.length = 0; vi.spyOn(console, "warn").mockImplementation(() => {}); });

  it("reads a page of sure tick boxes and one-word answers once, on the cheapest model", async () => {
    firstRead = [clear("1", "[ticked box: C]"), clear("2", "3"), clear("3", "It evaporates and condenses.")];
    const admin = setup();
    await run(admin);
    expect(calls).toEqual([{ role: "readerA", model: CLAUDE.haiku, asked: "" }]);
    expect(status(admin, "1")).toBe("single");
    expect(status(admin, "2")).toBe("single");
  });

  it("has the second reader re-read only the answers that need it", async () => {
    firstRead = [clear("1", "[ticked box: C]"), clear("2", "3"), clear("3", "It evaporates."), clear("4", "3 / 4.5 = 0.67")];
    const admin = setup();
    await run(admin);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ role: "readerB", model: CLAUDE.sonnet, asked: "Locate and read only these questions: 4. Do not return other questions." });
    expect(status(admin, "4")).toBe("agree");
    expect(status(admin, "2")).toBe("single");
  });

  it("re-reads a tick box the first reader was unsure of", async () => {
    firstRead = [clear("1", "[ticked box: A/C]"), clear("3", "It evaporates.")];
    await run(setup());
    expect(calls[1]).toMatchObject({ model: CLAUDE.sonnet, asked: "Locate and read only these questions: 1. Do not return other questions." });
  });

  it("gives a page holding an extended answer to the strongest reader, along with anything else on it that needs a second look", async () => {
    firstRead = [clear("1", "[ticked box: C]"), clear("4", "3 / 4.5 = 0.67"), clear("5", "A long answer about water treatment.")];
    const admin = setup();
    await run(admin);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ role: "readerB", model: CLAUDE.opus, asked: "Locate and read only these questions: 4, 5. Do not return other questions." });
    expect(status(admin, "5")).toBe("agree");
  });

  it("does not pay the strongest reader for a page the extended answer is not on", async () => {
    firstRead = [clear("3", "It evaporates."), clear("4", "0.67")];
    await run(setup());
    expect(calls.map((c) => c.model)).toEqual([CLAUDE.haiku, CLAUDE.sonnet]);
  });
});
