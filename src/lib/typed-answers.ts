/**
 * Typed answers (migration 0028): a student who struggles to write completes a test by typing into its
 * answer boxes, on a page opened from a link (/t/<token>) or in a fillable PDF that comes back by email
 * and is uploaded by the teacher. Both end in the same hand-in (typed.server.ts). Pure; no I/O.
 *
 * A typed answer is exactly what the student wrote, so it is stored with reading_status "typed": no
 * reader, no misread check, no image look-again, and a tick-box choice is marked by rule like a clean reading.
 */
import { optionName, parseOptions, type McqOption } from "./mcq-options";

/** Longest answer kept for one question, in characters. A six-mark answer is rarely a tenth of this. */
export const MAX_TYPED_CHARS = 8000;
/** Why a question left empty scored 0 without an AI marker. */
export const TYPED_BLANK_REASON = "Left blank (typed answers).";
/** The reading of an answer drawn with a PDF viewer's own pen on a returned fillable PDF; markers mark its picture. */
export const PDF_DRAWN_NOTE = "[drawn on the paper with the PDF's pen: see the image]";

/** A random link token: 32 URL-safe characters (192 bits). */
export function newToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,64}$/;

/** What is kept of one typed answer: Windows line ends made plain, trailing space trimmed, capped. */
export function cleanTyped(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.replace(/\r\n?/g, "\n").replace(/[^\S\n]+$/gm, "").trim().slice(0, MAX_TYPED_CHARS);
}

/** Keeps only answers to the paper's own questions, cleaned. */
export function cleanAnswers(answers: Record<string, unknown>, questionIds: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of questionIds) {
    const t = cleanTyped(answers[id]);
    if (t) out[id] = t;
  }
  return out;
}

/** The tick-box options a student can pick from, or none when the paper has no Options line for the question. */
export function typedOptions(q: { type: string | null; question_text: string | null }): McqOption[] {
  return q.type === "multiple_choice" ? parseOptions(q.question_text) : [];
}

/** The reading of chosen options, as a reader writes it, so autoMcq marks it by rule. */
export function chosenText(options: McqOption[], positions: number[]): string {
  return [...new Set(positions)].sort((a, b) => a - b)
    .filter((p) => p >= 1 && p <= options.length)
    .map((p) => `[chosen: ${optionName(options[p - 1]!)}]`).join(" ");
}

/** Which options (1 for the first) a stored chosen text names; used to show the student's picks again. */
export function chosenFromText(options: McqOption[], text: string): number[] {
  const out: number[] = [];
  options.forEach((o, i) => { if (text.includes(`[chosen: ${optionName(o)}]`)) out.push(i + 1); });
  return out;
}

/**
 * The answer rows of a handed-in typed paper, one per question. Every row carries the same fields
 * (rows inserted together with different fields have the missing ones sent as null, answer-rows.ts).
 * An empty answer is filed as blank and scored 0 by rule; the rest go to the markers as typed.
 */
export function typedAnswerRows(teacherId: string, scriptId: string, questionIds: string[], answers: Record<string, string>) {
  return questionIds.map((id) => {
    const text = cleanTyped(answers[id]);
    return {
      teacher_id: teacherId, script_id: scriptId, question_id: id, transcription: text, alt_transcription: "", transcription_edited: true, reading_flags: [] as string[],
      ...(text
        ? { reading_status: "typed", marks: null, exam_marks: null, verdict: null, reason: null, agreement: null }
        : { reading_status: "blank_auto", marks: 0, exam_marks: 0, verdict: "unattempted", reason: TYPED_BLANK_REASON, agreement: "single" }),
    };
  });
}

/** The marking pass that records why an empty typed answer scored 0. */
export function typedBlankPass(teacherId: string, answerId: string) {
  return { teacher_id: teacherId, answer_id: answerId, pass_type: "mark", role: "Rule", model: "rule", marks: 0, exam_marks: 0, verdict: "unattempted", reason: TYPED_BLANK_REASON };
}

// ---- Fillable PDF fields -------------------------------------------------------------------------

/** The hidden field that carries the link token, so a returned PDF finds its student. */
export const TOKEN_FIELD = "redpen_link";
const FIELD = /^rp_([0-9a-f-]{36})_(\d+)$/i;

/** A text field's name: the question it answers and which of that question's boxes it is. */
export const fieldName = (questionId: string, index: number) => `rp_${questionId}_${index}`;

/** The answers in a returned PDF's fields: each question's boxes joined in order with a new line. */
export function answersFromFields(fields: { name: string; value: string }[]): Record<string, string> {
  const byQ = new Map<string, { i: number; v: string }[]>();
  for (const f of fields) {
    const m = f.name.match(FIELD);
    if (!m) continue;
    const v = cleanTyped(f.value);
    if (!v) continue;
    byQ.set(m[1]!, [...(byQ.get(m[1]!) ?? []), { i: Number(m[2]), v }]);
  }
  const out: Record<string, string> = {};
  for (const [q, parts] of byQ) out[q] = parts.sort((a, b) => a.i - b.i).map((p) => p.v).join("\n");
  return out;
}

// ---- Teacher's view of a link ---------------------------------------------------------------------

export type LinkState = "none" | "ready" | "opened" | "handed_in";
export function linkState(link: { opened_at: string | null; submitted_at: string | null } | null | undefined): LinkState {
  if (!link) return "none";
  if (link.submitted_at) return "handed_in";
  return link.opened_at ? "opened" : "ready";
}

/** The email the teacher sends: a subject and a body with the link, for a mailto: or to paste. */
export function linkEmail(testTitle: string, url: string, firstName: string) {
  const subject = `${testTitle}: type your answers`;
  const body = [
    `Hi ${firstName},`,
    "",
    `Here is your link for ${testTitle}. Open it, tap an answer box on the test and type your answer. Your answers save as you go, so you can come back to the link later.`,
    "",
    "When you have finished, press Hand in.",
    "",
    url,
  ].join("\n");
  return { subject, body };
}

/** The email that goes with a fillable PDF. */
export function pdfEmail(testTitle: string, firstName: string) {
  const subject = `${testTitle}: type your answers`;
  const body = [
    `Hi ${firstName},`,
    "",
    `${testTitle} is attached. Open it in Adobe Acrobat Reader, Microsoft Edge or Chrome, click in each answer box and type your answer.`,
    "",
    "When you have finished, save the file (do not print it to PDF) and email it back to me.",
  ].join("\n");
  return { subject, body };
}
