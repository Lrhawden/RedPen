import { describe, expect, it } from "vitest";
import { assembleReport, commonReasons, examinerReportSchema, questionStats, readReport, reportInput, sampleAnswers, statsLine, type ReportAnswer, type ReportQuestion } from "./examiner-report";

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
    expect(Object.keys(input[0]!).sort()).toEqual(["mark_scheme", "marker_reasons", "max_marks", "number", "question", "sample_answers", "stats", "type"]);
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
