import { describe, expect, it } from "vitest";
import { assembleReport, levelCounts, beliefText, commonReasons, examinerReportSchema, lossByScript, questionStats, reach, readReport, reportInput, sampleAnswers, statsLine, type ReportAnswer, type ReportQuestion } from "./examiner-report";

const q: ReportQuestion = { id: "q1", number: "3(b)", max_marks: 2, type: "short", question_text: "Name the products.", mark_scheme: "copper chloride (1) water (1)" };
const ans = (marks: number, text = `answer ${marks}`, extra: Partial<ReportAnswer> = {}): ReportAnswer => ({
  question_id: "q1", marks, exam_marks: marks, teacher_marks: null, reading_status: "single", transcription: text, reason: marks < 2 ? "Formula given instead of water." : "Both products named.", ...extra,
});

describe("class figures for a question", () => {
  it("counts the spread, mean, full and zero marks", () => {
    const s = questionStats(q, [ans(0), ans(1), ans(2), ans(2)], "standard");
    expect(s).toEqual({ answered: 4, mean_pct: 63, full_pct: 50, zero_pct: 25, spread: [1, 1, 2] });
  });
  it("leaves out answers not found on the scans, unless the teacher marked them", () => {
    const s = questionStats(q, [ans(2), ans(0, "", { reading_status: "not_found" }), ans(0, "", { reading_status: "not_found", teacher_marks: 1 })], "exam");
    expect(s.answered).toBe(2);
    expect(s.spread).toEqual([0, 1, 1]);
  });
  it("uses the teacher's mark first", () => {
    expect(questionStats(q, [ans(0, "x", { teacher_marks: 2, teacher_marks_status: "read" })], "standard").full_pct).toBe(100);
  });
  it("reads as one line", () => {
    expect(statsLine({ answered: 1, mean_pct: 50, full_pct: 0, zero_pct: 0, spread: [0, 1, 0] })).toBe("Mean 50% · full marks 0% · no marks 0% · 1 answer");
  });
});

describe("what the model sees", () => {
  it("samples answers across the range of marks, lowest first", () => {
    const answers = [0, 0, 0, 1, 1, 1, 1, 2, 2, 2].map((m, i) => ans(m, `answer ${i}`));
    const s = sampleAnswers(q, answers, "standard", 3);
    expect(s.map((x) => x.marks)).toEqual([0, 1, 2]);
  });
  it("skips blank answers", () => {
    expect(sampleAnswers(q, [ans(0, "  "), ans(1, "water")], "standard")).toEqual([{ marks: 1, answer: "water" }]);
  });
  it("lists the commonest reasons for lost marks once each", () => {
    expect(commonReasons(q, [ans(0), ans(1), ans(2), ans(1, "y", { reason: "Only one product." })], "standard")).toEqual(["Formula given instead of water.", "Only one product."]);
  });
  it("never includes anything but the question, figures, reasons and answers", () => {
    const input = reportInput([q], [ans(1)], "standard");
    expect(Object.keys(input[0]!).sort()).toEqual(["mark_scheme", "marker_reasons", "marks_lost", "max_marks", "number", "question", "sample_answers", "stats", "students_losing_marks", "type"]);
    expect(JSON.stringify(input)).not.toContain("script");
  });
  it("adds what examiners report nationally when the topic matches, on an AQA physics paper", () => {
    const renewable = { ...q, question_text: "Explain what is meant by a renewable energy resource.", mark_scheme: "replenished (1)" };
    const input = reportInput([renewable], [ans(1)], "standard", { board: "AQA", title: "Physics Paper 1" });
    expect(input[0]!.national_notes?.join(" ")).toMatch(/replenished/);
    // Not on another subject's paper, another board's, or one whose subject is not known.
    expect(reportInput([renewable], [ans(1)], "standard", { board: "AQA", title: "Chemistry Paper 1" })[0]!.national_notes).toBeUndefined();
    expect(reportInput([renewable], [ans(1)], "standard")[0]!.national_notes).toBeUndefined();
  });
});

describe("the stored report", () => {
  it("joins the model's words to the figures and keeps questions it skipped", () => {
    const input = reportInput([q, { ...q, id: "q2", number: "4" }], [ans(1)], "standard");
    const out = examinerReportSchema.parse({ overview: " Good. ", questions: [{ number: "3 (b)", summary: "Mixed.", errors: "H2O for water." }], next_steps: ["Practise word equations.", " "] });
    const r = assembleReport(input, out, 1, "2026-11-12T10:00:00Z");
    expect(r.overview).toBe("Good.");
    expect(r.questions[0]).toMatchObject({ number: "3(b)", summary: "Mixed.", errors: "H2O for water.", did_well: "" });
    expect(r.questions[1]).toMatchObject({ number: "4", summary: "" });
    expect(r.next_steps).toEqual(["Practise word equations."]);
    expect(readReport(r)).toEqual(r);
    expect(readReport(null)).toBeNull();
  });
});

describe("priorities ranked by marks lost", () => {
  const qs: ReportQuestion[] = [
    { id: "a", number: "1", max_marks: 2, question_text: "", mark_scheme: "" },
    { id: "b", number: "2(a)", max_marks: 1, question_text: "", mark_scheme: "" },
    { id: "c", number: "3", max_marks: 1, question_text: "", mark_scheme: "" },
  ];
  const a = (script_id: string, question_id: string, marks: number): ReportAnswer => ({ script_id, question_id, marks, exam_marks: marks, teacher_marks: null, reading_status: "single", transcription: "x", reason: "r" });
  const answers = [a("s1", "a", 0), a("s2", "a", 1), a("s1", "b", 0), a("s2", "b", 0), a("s1", "c", 1), a("s2", "c", 1)];
  const loss = lossByScript(qs, answers, "standard");

  it("counts the marks each student lost on each question", () => {
    expect(loss.get("1")).toEqual(new Map([["s1", 2], ["s2", 1]]));
    expect(loss.get("3")).toEqual(new Map());
  });
  it("counts students once across several questions", () => {
    expect(reach(["1", "2(a)"], loss)).toEqual({ students: 2, marks: 5 });
    expect(reach(["Q2(a)", "2a"], loss)).toEqual({ students: 2, marks: 2 });
  });
  it("ranks the model's priorities by the marks lost on their questions, and drops numbers not on the paper", () => {
    const input = reportInput(qs, answers, "standard");
    const out = examinerReportSchema.parse({
      headline: "Most marks were lost on one idea.",
      priorities: [
        { title: "Small one", questions: ["2a", "99"], misconception: "m", action: "do", minutes: "10", check_question: "q", check_answer: "a" },
        { title: "Big one", questions: ["1", "2(a)"], misconception: "m", action: "do", minutes: 12 },
        { title: "Nothing real", questions: ["99"] },
      ],
      misconceptions: [{ belief: "Students think x.", correct: "y", questions: ["1"], example: "x" }],
      exam_technique: ["Units missed.", " "],
      questions: [{ number: "1", errors: "Gave one point.", teaching: "Two-step answers." }],
    });
    const r = assembleReport(input, out, 2, "2026-11-17T10:00:00Z", loss);
    expect(r.priorities!.map((p) => [p.title, p.questions, p.marks_lost, p.students])).toEqual([["Big one", ["1", "2(a)"], 5, 2], ["Small one", ["2(a)"], 2, 2]]);
    expect(r.priorities![1]!.minutes).toBe(10);
    expect(r.overview).toBe("Most marks were lost on one idea.");
    expect(r.misconceptions![0]).toMatchObject({ belief: "Students think x.", students: 2 });
    expect(r.exam_technique).toEqual(["Units missed."]);
    expect(r.secure).toEqual(["3"]);
    expect([r.marks_lost, r.priority_marks_lost]).toEqual([5, 5]);
    expect(r.next_steps).toEqual(["Big one: do", "Small one: do"]);
    expect(r.questions[0]).toMatchObject({ errors: "Gave one point.", teaching: "Two-step answers." });
  });
  it("still reads a report written before priorities existed", () => {
    const old = { overview: "Old.", questions: [], next_steps: ["x"], scripts: 3, written_at: "2026-11-13T10:00:00Z" };
    expect(readReport(old)?.priorities).toBeUndefined();
  });
});

describe("beliefText", () => {
  it("drops the lead-in and starts with a capital", () => {
    expect(beliefText("Students think coloured light mixes like paint.")).toBe("Coloured light mixes like paint.");
    expect(beliefText("Students believe that O is oxygen gas.")).toBe("O is oxygen gas.");
    expect(beliefText("White has no colour.")).toBe("White has no colour.");
  });
});

describe("feedback level counts in the report input", () => {
  const q: ReportQuestion = { id: "q1", number: "1", max_marks: 3, question_text: "Explain.", mark_scheme: "x" };
  const a = (level: string | null): ReportAnswer => ({ question_id: "q1", marks: 1, exam_marks: 1, teacher_marks: null, reading_status: "single", transcription: "t", reason: "r", feedback_level: level });
  it("counts each level", () => {
    expect(levelCounts([a("task"), a("process"), a("process"), a("exam_technique"), a(null), a("other")])).toEqual({ task: 1, process: 2, exam_technique: 1 });
  });
  it("is left out when no answer was labelled", () => {
    expect(levelCounts([a(null)])).toBeNull();
    expect(reportInput([q], [a(null)], "standard")[0]!.feedback_levels).toBeUndefined();
  });
  it("goes into the question's input", () => {
    expect(reportInput([q], [a("exam_technique"), a("exam_technique")], "standard")[0]!.feedback_levels).toEqual({ task: 0, process: 0, exam_technique: 2 });
  });
});
