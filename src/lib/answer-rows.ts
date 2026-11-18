/**
 * The answer row a script holds for each question before it is read. Pure; no I/O.
 *
 * Split confirmation writes these in the browser, and Retry puts back any that are missing on the
 * server (script-answers.server.ts), so both build them here. Every row carries the same fields: rows
 * inserted together with different fields have the missing ones sent as null, and a null transcription
 * is refused, which once stopped a whole class from being confirmed.
 */
export const NO_INK_REASON = "No new ink compared with the blank paper.";

/** `blank` is true when every image of the answer showed no new ink against the blank paper. */
export function newAnswerRow(teacherId: string, scriptId: string, questionId: string, blank: boolean) {
  return {
    teacher_id: teacherId, script_id: scriptId, question_id: questionId, transcription: "",
    ...(blank
      ? { reading_status: "blank_auto", marks: 0, exam_marks: 0, verdict: "unattempted", reason: NO_INK_REASON, agreement: "single" }
      : { reading_status: "pending", marks: null, exam_marks: null, verdict: null, reason: null, agreement: null }),
  };
}

/** The marking pass that records why a blank answer scored 0 without an AI marker. */
export function noInkPass(teacherId: string, answerId: string) {
  return { teacher_id: teacherId, answer_id: answerId, pass_type: "mark", role: "Rule", model: "rule", marks: 0, exam_marks: 0, verdict: "unattempted", reason: NO_INK_REASON };
}

/** An answer is filed as blank when it has images and every one of them was flagged as showing no new ink. */
export const allCropsBlank = (crops: { flags: string[] | null }[]) => crops.length > 0 && crops.every((c) => (c.flags ?? []).includes("auto_blank"));
