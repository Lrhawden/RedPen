import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLAUDE } from "../ai/models";
import { fakeAdmin } from "@/test/fake-admin";
import type { JobContext } from "./types";

interface Call { role: string; model: string; effort?: string; numbers: string[]; opening: string; cached: boolean; system: string; parts: { type: string; text?: string; cache?: boolean | string }[]; at: number }
const calls: Call[] = [];
/** What each marker says, by question number. Anything not listed gets full agreement on 1 mark. */
const says: Record<string, Record<string, number>> = {
  "4": { Strict: 2, Meaning: 1 },
  "6": { "Strict extended": 3, "Meaning extended": 3, Sceptic: 3 },
};

vi.mock("../ai/call-model.server", () => ({
  callModel: async () => ({ questions: [], www: [], ebi: [] }),
  callModelMeta: async (args: { role: string; model: string; effort?: string; system: string; parts: { type: string; text?: string; cache?: boolean | string }[] }) => {
    const closing = args.role === "Referee" ? "" : args.parts[1]?.text ?? "";
    // The referee lists its questions as objects; a marker's closing part starts with the numbers asked for.
    const numbers = args.role === "Referee"
      ? [...args.parts.map((p) => p.text ?? "").join("\n").split("DISPUTED ANSWERS AND MARKER VIEWS").at(-1)!.matchAll(/\{"number":"([^"]+)","max_marks"/g)].map((m) => m[1]!)
      : JSON.parse(closing.slice(closing.indexOf("["), closing.indexOf("]") + 1)) as string[];
    const at = calls.length;
    // A marker takes a moment, so a request sent after another has finished is seen to start after it.
    await new Promise((r) => setTimeout(r, 5));
    calls.push({ role: args.role, model: args.model, ...(args.effort ? { effort: args.effort } : {}), numbers, opening: args.parts[0]?.text ?? "", cached: !!args.parts[0]?.cache, system: args.system, parts: args.parts, at });
    return { model: args.model, data: { answers: numbers.map((number) => { const marks = says[number]?.[args.role] ?? 1; return { number, marks, exam_marks: marks, verdict: "partial", reason: "r", calc: null }; }) } };
  },
}));

import { markScript, referee } from "./mark-script.server";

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

  it("gives a tick box the readers disagreed on a second marker instead of trusting one; once both markers have read the image and agree, there is nothing left for the teacher", async () => {
    const admin = setup();
    await run(admin);
    expect(call("Meaning")!.numbers).toContain("5");
    expect(finalAnswer(admin, "5")).toMatchObject({ marks: 1, agreement: "unanimous", needs_review: false, review_reasons: [] });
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

  it("keeps the paper's opening in the cache for an hour, because a class is marked in bursts", async () => {
    await run(setup());
    expect(calls.every((c) => c.parts[0]!.cache === "1h")).toBe(true);
  });

  it("sends the three markers of an extended answer the student's part before their role, cached, one marker first", async () => {
    await run(setup());
    const three = ["Strict extended", "Meaning extended", "Sceptic"].map((role) => call(role)!);
    for (const c of three) {
      expect(c.parts[1]!.text).toContain("THIS STUDENT'S TRANSCRIPT");
      expect(c.parts[1]!.text).not.toContain("YOUR ROLE");
      expect(c.parts[1]!.cache).toBe(true);
      expect(c.parts.at(-1)!.text).toContain("YOUR ROLE");
      expect(c.parts.at(-1)!.cache).toBeUndefined();
    }
    // The same bytes up to the cache marker, or the second and third would not find the first one's entry.
    expect(new Set(three.map((c) => c.parts[1]!.text)).size).toBe(1);
    expect(new Set(three.map((c) => c.system)).size).toBe(1);
    // The first has answered before the other two are sent.
    expect(three[0]!.at).toBeLessThan(Math.min(three[1]!.at, three[2]!.at));
    expect(calls.indexOf(three[0]!)).toBeLessThan(Math.min(calls.indexOf(three[1]!), calls.indexOf(three[2]!)));
  });

  it("puts the cache marker after the image when an extended answer is sent with one", async () => {
    const admin = setup();
    admin.tables["answers"]!.find((a) => a["id"] === "a6")!["reading_status"] = "unclear";
    admin.tables["answer_crops"] = [{ script_id: "s", question_id: "q6", region_index: 0, image_path: "t/s/q6_0.jpg" }];
    await run(admin);
    const parts = call("Sceptic")!.parts;
    const image = parts.findIndex((p) => p.type === "image");
    expect(image).toBeGreaterThan(1);
    expect(parts[1]!.cache).toBeUndefined();
    expect(parts[image]!.cache).toBe(true);
    expect(parts.slice(image + 1).map((p) => p.type)).toEqual(["text"]);
  });

  it("leaves the two markers of ordinary answers as they were: role first, nothing cached after the opening", async () => {
    await run(setup());
    for (const role of ["Strict", "Meaning"]) {
      expect(call(role)!.parts[1]!.text).toMatch(/^QUESTION NUMBERS TO MARK\n.*\nYOUR ROLE/);
      expect(call(role)!.parts.slice(1).some((p) => p.cache)).toBe(false);
    }
  });

  it("does not ask a marker again for answers a previous attempt already saved", async () => {
    const admin = setup();
    await run(admin);
    calls.length = 0;
    await run(admin);
    expect(calls).toHaveLength(0);
  });

  it("marks a six-mark answer typed as short as extended, and does not flag it when its markers agree", async () => {
    const admin = setup();
    admin.tables["questions"]!.find((q) => q["id"] === "q6")!["type"] = "short";
    await run(admin);
    expect(call("Strict extended")).toMatchObject({ numbers: ["6"] });
    const a = finalAnswer(admin, "6") as { review_reasons: string[] };
    expect(a.review_reasons).not.toContain("6-mark question");
    expect(a.review_reasons.filter((r) => r !== "random check")).toEqual([]);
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

describe("the referee", () => {
  beforeEach(() => { calls.length = 0; });
  const settle = async (admin: ReturnType<typeof setup>) => {
    await run(admin);
    const marking = [...calls];
    calls.length = 0;
    await referee({ admin: admin as unknown as JobContext["admin"], job: { ...job, id: "jr" } as JobContext["job"] });
    return { marking, ref: calls.find((c) => c.role === "Referee")! };
  };

  it("is sent the rules and only the disputed questions, not the whole paper", async () => {
    const { ref } = await settle(setup());
    const text = ref.parts.filter((p) => p.type === "text").map((p) => p.text).join("");
    expect(text).toContain("SENIOR EXAMINER SETTLING MARKER DISAGREEMENTS");
    expect(text).toContain('"number":"4"');
    expect(text).not.toContain('"number":"3"');
    expect(ref.numbers).toEqual(["4"]);
  });

  it("caches the rules, which every script of the class shares, and nothing that is this student's", async () => {
    const { ref } = await settle(setup());
    expect(ref.parts[0]!.cache).toBe("1h");
    expect(ref.parts[0]!.text).toContain("BOARD RULES");
    expect(ref.parts[0]!.text!.endsWith("QUESTIONS, MARK SCHEME AND GUIDANCE\n")).toBe(true);
    expect(ref.parts[0]!.text).not.toContain('"number"');
    expect(ref.parts.slice(1).some((p) => p.cache)).toBe(false);
    // The two parts join into one unbroken prompt: the questions' guidance follows its heading.
    expect(ref.parts[1]!.text!.startsWith("[{")).toBe(true);
  });

  it("settles the mark", async () => {
    const admin = setup();
    await settle(admin);
    expect(finalAnswer(admin, "4")).toMatchObject({ marks: 1, agreement: "refereed" });
  });
});
