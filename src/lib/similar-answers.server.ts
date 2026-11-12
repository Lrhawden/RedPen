import { z } from "zod";
import { callModel } from "./ai/call-model.server";
import { MARKING_MODELS } from "./ai/profiles";

const PROMPT = (q: { number: string; max_marks: number; question_text: string; mark_scheme: string }, reference: string, marks: number, candidates: string) => `A teacher has just settled the mark for one student's answer. Find the other students' answers to the same question that deserve exactly the same mark for the same reason.
QUESTION ${q.number} (${q.max_marks} mark${q.max_marks === 1 ? "" : "s"}): ${q.question_text}
MARK SCHEME: ${q.mark_scheme}
THE TEACHER GAVE ${marks} OUT OF ${q.max_marks} TO THIS ANSWER: ${JSON.stringify(reference)}
An answer is "same" only if it makes the same point or points, with the same mistake or the same thing missing, so the teacher would give it ${marks} for the same reason. Different wording, spelling or word order is fine. If it adds or loses any point that changes the mark, or you are unsure, leave it out.
Return only JSON: {"same":[numbers of the candidate answers]}

CANDIDATE ANSWERS, numbered
${candidates}`;

const schema = z.object({ same: z.array(z.coerce.number()).nullable().optional().transform((v) => v ?? []) });

/**
 * Which candidate answers make the same point as the one the teacher marked, judged by a cheap model.
 * Only answers are sent, never a student's name. Returns the candidates' indexes.
 */
export async function sameMeaning(teacherId: string, q: { number: string; max_marks: number; question_text: string; mark_scheme: string }, reference: string, marks: number, candidates: string[]): Promise<number[]> {
  if (!candidates.length) return [];
  const list = candidates.map((c, i) => `${i + 1}. ${JSON.stringify(c.slice(0, 400))}`).join("\n");
  const out = await callModel({
    teacherId, kind: "similar_answers", role: "Similar answers", model: MARKING_MODELS.similarAnswers,
    system: "You compare students' exam answers for a teacher. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT({ ...q, question_text: q.question_text.slice(0, 600), mark_scheme: q.mark_scheme.slice(0, 1200) }, reference.slice(0, 600), marks, list) }],
    schema, maxTokens: 400 + candidates.length * 4,
  });
  return [...new Set(out.same.map((n) => n - 1).filter((i) => Number.isInteger(i) && i >= 0 && i < candidates.length))];
}
