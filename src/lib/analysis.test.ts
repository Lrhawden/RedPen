import { describe, expect, it } from "vitest";
import { buildAnalysis, csvCell, examMark, marksCsv } from "./analysis";
import { pilotStats, type PilotAnswer } from "./pilot";

const S = [{ id: "s1", first_name: "Amy", last_name: "Ng", candidate_number: "1001" }, { id: "s2", first_name: "Ben", last_name: "Ode", candidate_number: null }];
const Q = [{ id: "q1", number: "01.1", max_marks: 2, topic: "Energy", type: "short" }, { id: "q2", number: "01.2", max_marks: 4, topic: "Forces", type: "calculation" }];
const A = [
  { student_id: "s1", question_id: "q1", marks: 2, exam_marks: 1, teacher_marks: null, needs_review: false },
  { student_id: "s1", question_id: "q2", marks: 4, exam_marks: 4, teacher_marks: null, needs_review: true },
  { student_id: "s2", question_id: "q1", marks: 0, exam_marks: 0, teacher_marks: null, needs_review: false },
  { student_id: "s2", question_id: "q2", marks: 1, exam_marks: 1, teacher_marks: 3, needs_review: true },
];

describe("analysis", () => {
  it("uses exam-standard marks, capped by the effective mark", () => {
    expect(examMark(A[0]!, "standard")).toBe(1);
    expect(examMark(A[3]!, "standard")).toBe(1);
    expect(examMark(A[3]!, "exam")).toBe(3);
  });
  it("averages, topics, weakest and below threshold", () => {
    const r = buildAnalysis(S, Q, A, "standard", 50);
    expect(r.perQuestion.map((p) => p.pct)).toEqual([25, 62.5]);
    expect(r.perTopic).toEqual([{ topic: "Energy", pct: 25 }, { topic: "Forces", pct: 62.5 }]);
    expect(r.weakest[0]!.question.number).toBe("01.1");
    expect(r.rows.map((x) => x.pct)).toEqual([83.3, 16.7]);
    expect(r.below.map((x) => x.student.id)).toEqual(["s2"]);
  });
  it("marks CSV columns and flagged count", () => {
    const lines = marksCsv(S, Q, A, "standard").trim().split("\r\n");
    expect(lines[0]).toBe("Student,Candidate number,Q01.1,Q01.2,Total,%,Exam-standard total,Exam %,Answers flagged");
    expect(lines[1]).toBe("Amy Ng,1001,2,4,6,100,5,83.3,1");
    expect(lines[2]).toBe("Ben Ode,,0,3,3,50,1,16.7,0");
  });
  it("adds each student's grade from the total as given when the paper has grade boundaries", () => {
    const lines = marksCsv(S, Q, A, "standard", { basis: "percent", below: "U", grades: [{ label: "5+", min: 90 }, { label: "4", min: 50 }] }).trim().split("\r\n");
    expect(lines[0]).toBe("Student,Candidate number,Q01.1,Q01.2,Total,%,Grade,Exam-standard total,Exam %,Answers flagged");
    expect(lines[1]).toBe("Amy Ng,1001,2,4,6,100,5+,5,83.3,1");
    expect(lines[2]).toBe("Ben Ode,,0,3,3,50,4,1,16.7,0");
  });
  it("guards CSV formulas and quotes", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-3")).toBe("-3");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
  });
});

describe("pilot stats (hand-checked sample)", () => {
  const r = (id: string, type: string, pilot: number | null, ai: number, strict: number, edited = false): PilotAnswer =>
    ({ answer_id: id, script_id: "x", student: "Amy", question: id, type, pilot_marks: pilot, marks: ai, strict_marks: strict, transcription_edited: edited });
  const rows = [r("a", "short", 2, 2, 1), r("b", "short", 1, 2, 1), r("c", "calculation", 3, 3, 3, true), r("d", "extended", 1, 4, 2), r("e", "short", null, 1, 1)];
  const s = pilotStats(rows);
  it("compares only answers with a pilot mark", () => expect(s.compared).toBe(4));
  it("exact 2/4 and within one 3/4", () => { expect(s.exactPct).toBe(50); expect(s.within1Pct).toBe(75); });
  it("by type", () => expect(s.byType).toEqual([{ type: "calculation", compared: 1, exactPct: 100 }, { type: "extended", compared: 1, exactPct: 0 }, { type: "short", compared: 2, exactPct: 50 }]));
  it("strict alone 2/4 vs ensemble 2/4", () => { expect(s.strictExactPct).toBe(50); expect(s.ensembleExactPct).toBe(50); });
  it("transcriptions edited 1/5", () => expect(s.editedPct).toBe(20));
  it("biggest disagreement first", () => expect(s.disagreements.map((d) => d.question)).toEqual(["d", "b"]));
});
