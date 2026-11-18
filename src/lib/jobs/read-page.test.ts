import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE } from "../ai/models";
import { fakeAdmin } from "@/test/fake-admin";
import type { JobContext } from "./types";

interface Call { role: string; model: string; asked: string; texts: string[]; cached: boolean }
const calls: Call[] = [];
type Read = { number: string; text: string; legibility: string };
/** What the first reader reports for each question on the page. */
let firstRead: Read[] = [];
/** What the second reader makes of a question, where it does not simply confirm the first reading. */
let secondRead: Record<string, { text: string; legibility?: string }> = {};

vi.mock("../ai/call-model.server", () => ({
  callModelMeta: async (args: { role: string; model: string; parts: { type: string; text?: string; cache?: boolean }[] }) => {
    const texts = args.parts.flatMap((p) => (p.type === "text" ? [p.text ?? ""] : []));
    const asked = texts.find((t) => t.startsWith("Locate and read only these questions")) ?? "";
    const labelled = texts.flatMap((t) => { const m = /^Question (\d[^\s.:]*)/.exec(t); return m ? [m[1]!] : []; });
    calls.push({ role: args.role, model: args.model, asked, texts, cached: args.parts[0]?.cache === true });
    const wanted = (r: Read) => (asked ? asked.includes(` ${r.number}`) : labelled.length ? labelled.includes(r.number) : true);
    const answers = firstRead.filter(wanted).map((r) => {
      const second = args.role === "readerB" ? { legibility: "clear", ...(secondRead[r.number] ?? {}) } : {};
      return { ...r, ...second, answer_area_visible: true, where: null };
    });
    return { model: args.model, data: { answers } };
  },
}));

import { MISSING_ANSWERS_MESSAGE, readPage } from "./read-page.server";

const QUESTIONS = [
  { id: "q1", number: "1", order_index: 1, type: "multiple_choice", max_marks: 1, question_text: "Which metal is magnetic?\nOptions: A Iron | B Copper | C Zinc", mark_scheme: "Correct option: A Iron" },
  { id: "q2", number: "2", order_index: 2, type: "short", max_marks: 1, question_text: "Name the force that slows the sledge.", mark_scheme: "friction (1)" },
  { id: "q3", number: "3", order_index: 3, type: "short", max_marks: 2, question_text: "Explain why the puddle dries up.", mark_scheme: "the water evaporates (1)" },
  { id: "q4", number: "4", order_index: 4, type: "calculation", max_marks: 2, question_text: "Calculate the current.", mark_scheme: "0.67 A (2)" },
  { id: "q5", number: "5", order_index: 5, type: "extended", max_marks: 6, question_text: "Describe how water is treated.", mark_scheme: "filtration, chlorination" },
];
const clear = (number: string, text: string) => ({ number, text, legibility: "clear" });
const unsure = (number: string, text: string) => ({ number, text, legibility: "some_uncertain" });

function setup({ template = false, answers = true } = {}) {
  return fakeAdmin({
    scripts: [{ id: "s", student_id: null, assessment_id: "a", assessments: { paper_id: "p", papers: { layout_mode: template ? "template" : "whole_page" } } }],
    questions: QUESTIONS.map((q) => ({ ...q, paper_id: "p" })),
    answers: answers ? QUESTIONS.map((q) => ({ id: `a${q.number}`, script_id: "s", question_id: q.id, transcription_edited: false, reading_status: "pending" })) : [],
    question_regions: template ? QUESTIONS.map((q) => ({ question_id: q.id, page_number: 1 })) : [],
    answer_crops: template ? QUESTIONS.map((q) => ({ script_id: "s", question_id: q.id, page_number: 1, region_index: 0, image_path: `${q.id}.jpg`, flags: [] })) : [],
    passes: [],
  });
}
type AdminStub = ReturnType<typeof setup>;
const job = { id: "j", script_id: "s", teacher_id: "t", payload: { top_path: "top.jpg", bottom_path: "bottom.jpg" } } as unknown as JobContext["job"];
const templateJob = { id: "j", script_id: "s", teacher_id: "t", payload: { template_page_number: 1 } } as unknown as JobContext["job"];
const run = (admin: AdminStub, j = job) => readPage({ admin: admin as unknown as JobContext["admin"], job: j });
const answer = (admin: AdminStub, number: string) => admin.tables["answers"]!.find((a) => a["id"] === `a${number}`)!;
const status = (admin: AdminStub, number: string) => answer(admin, number)["reading_status"];

beforeEach(() => { calls.length = 0; secondRead = {}; vi.spyOn(console, "warn").mockImplementation(() => {}); });

describe("reading a page", () => {
  it("reads tick boxes, prose and an extended answer once, on the cheapest model, when the reader is sure", async () => {
    firstRead = [clear("1", "[chosen: A Iron]"), clear("2", "friction"), clear("3", "x has 3 dots and K has 2 dots"), clear("5", "A long answer about water treatment.")];
    const admin = setup();
    await run(admin);
    expect(calls.map((c) => [c.role, c.model, c.asked])).toEqual([["readerA", CLAUDE.haiku, ""]]);
    expect(status(admin, "1")).toBe("single");
    expect(status(admin, "5")).toBe("single");
  });

  it("has the second reader check the calculation, and shows it the first reading", async () => {
    firstRead = [clear("1", "[chosen: A Iron]"), clear("3", "It evaporates."), clear("4", "3 / 4.5 = 0.67"), clear("5", "A long answer.")];
    const admin = setup();
    await run(admin);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ role: "readerB", model: CLAUDE.sonnet, asked: "Locate and read only these questions: 4. Do not return other questions." });
    expect(calls[1]!.texts).toContain('First readings (may be wrong):\nQuestion 4: "3 / 4.5 = 0.67"');
    expect(calls[1]!.texts.some((t) => t.startsWith("READER ROLE\nYou are the second reader.") && t.includes("The image decides"))).toBe(true);
    expect(status(admin, "4")).toBe("agree");
    expect(status(admin, "3")).toBe("single");
  });

  it("has the second reader check an answer that is one number, where a stray stroke can pass for a digit", async () => {
    firstRead = [clear("2", "361"), clear("3", "It evaporates.")];
    secondRead = { "2": { text: "36" } };
    const admin = setup();
    await run(admin);
    expect(calls[1]!.asked).toBe("Locate and read only these questions: 2. Do not return other questions.");
    expect(answer(admin, "2")).toMatchObject({ transcription: "36", alt_transcription: "361", reading_status: "differ" });
  });

  it("has the second reader check a written answer the first reader was unsure of, but not a tick box or an extended answer", async () => {
    firstRead = [unsure("1", "[chosen: A Iron/C Zinc]"), unsure("3", "It evaporates."), unsure("5", "A long answer.")];
    const admin = setup();
    await run(admin);
    expect(calls.map((c) => c.role)).toEqual(["readerA", "readerB"]);
    expect(calls[1]!.asked).toBe("Locate and read only these questions: 3. Do not return other questions.");
    expect(status(admin, "1")).toBe("unclear");
    expect(status(admin, "3")).toBe("agree");
    expect(status(admin, "5")).toBe("unclear");
  });

  it("keeps the check's reading, with the first reading beside it, when the check changes it", async () => {
    firstRead = [clear("4", "2 / 4 = 0.8 A"), unsure("3", "hcat makes it go")];
    secondRead = { "4": { text: "2 / 4 = 0.5 A" }, "3": { text: "heat makes it go", legibility: "some_uncertain" } };
    const admin = setup();
    await run(admin);
    expect(answer(admin, "4")).toMatchObject({ transcription: "2 / 4 = 0.5 A", alt_transcription: "2 / 4 = 0.8 A", reading_status: "differ" });
    expect(answer(admin, "3")).toMatchObject({ transcription: "heat makes it go", alt_transcription: "hcat makes it go", reading_status: "unclear" });
  });

  it("sends the instructions as a cached part, so later pages read them at the cache rate", async () => {
    firstRead = [clear("4", "3 / 4.5 = 0.67")];
    await run(setup());
    expect(calls.map((c) => c.cached)).toEqual([true, true]);
  });
});

describe("reading answer crops", () => {
  it("labels each image with the printed question or the tick-box options, and never the mark scheme", async () => {
    firstRead = [clear("1", "[chosen: A Iron]"), clear("2", "friction"), clear("3", "It evaporates."), clear("5", "A long answer.")];
    await run(setup({ template: true }), templateJob);
    expect(calls).toHaveLength(1);
    const texts = calls[0]!.texts;
    expect(texts).toContain('Question 2. The printed question, for context only: "Name the force that slows the sledge.". The student\'s answer:');
    expect(texts).toContain("Question 1 (tick boxes; the options in printed order are: A Iron | B Copper | C Zinc):");
    for (const q of QUESTIONS) for (const c of calls) for (const t of c.texts) expect(t).not.toContain(q.mark_scheme);
    expect(texts.join("\n")).not.toMatch(/Correct option/);
  });

  it("puts the first reading under the label of each answer the second reader checks", async () => {
    firstRead = [clear("2", "friction"), unsure("3", "It evaporales"), clear("4", "3 / 4.5 = 0.67")];
    secondRead = { "3": { text: "It evaporates" } };
    const admin = setup({ template: true });
    await run(admin, templateJob);
    expect(calls.map((c) => c.role)).toEqual(["readerA", "readerB"]);
    const second = calls[1]!.texts;
    expect(second).toContain('Question 3. The printed question, for context only: "Explain why the puddle dries up.". The student\'s answer:\nFirst reading (may be wrong): "It evaporales"');
    expect(second).toContain('Question 4. The printed question, for context only: "Calculate the current.". The student\'s answer:\nFirst reading (may be wrong): "3 / 4.5 = 0.67"');
    expect(second.some((t) => t.startsWith("Question 2"))).toBe(false);
    for (const q of QUESTIONS) for (const t of second) expect(t).not.toContain(q.mark_scheme);
    expect(answer(admin, "3")).toMatchObject({ transcription: "It evaporates", alt_transcription: "It evaporales", reading_status: "differ" });
    expect(status(admin, "4")).toBe("agree");
    expect(status(admin, "2")).toBe("single");
  });
});

describe("a script whose answer rows are missing", () => {
  it("stops before any AI request, with a message that says what to do", async () => {
    firstRead = [clear("2", "friction")];
    for (const [template, j] of [[false, job], [true, templateJob]] as const) {
      await expect(run(setup({ template, answers: false }), j)).rejects.toThrow(MISSING_ANSWERS_MESSAGE);
    }
    expect(calls).toHaveLength(0);
    expect(MISSING_ANSWERS_MESSAGE).toMatch(/Press Retry/);
  });
});
