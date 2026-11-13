import { callModel } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { writeBreakdownSchema } from "../ai/schemas";
import { feedbackWritingText, tidyFeedback } from "../feedback-style";
import { readBreakdown, type Breakdown } from "../feedback-tailoring";
import { examinerNotesFor } from "../examiner-notes";
import type { Admin, JobContext } from "./types";
import { questionKey } from "../question-number";

const PROMPT = (board: string, questions: string) => `You are an experienced GCSE science teacher writing a question-by-question breakdown of a ${board} paper.
It is printed under a student's marked answer, only for questions the student lost marks on, so each part must make sense on its own.
For each question return:
- steps: two to four short steps a student follows to answer this question. Each step is one short sentence.
- model_answer: an answer that earns full marks on this mark scheme, written as a strong student would write it. For multiple choice, the letter and the option text.
- mistake: the one mistake that most often loses marks on this question, and what to do instead. One or two sentences.
- practice_question: one new question on the same idea at the same level, which the student can answer in a line or two. Do not reuse this question's numbers or wording.
- practice_answer: the answer to the practice question, for the teacher.
Use the mark scheme as the authority. Do not invent marking points.
Where a question has examiner_notes (what exam board examiners saw students get wrong on this topic in past series), base the mistake on them when one fits this question.
HOW TO WRITE (it is printed and handed to the student)
${feedbackWritingText()}
Return only JSON: {"questions":[{"number":"","steps":[""],"model_answer":"","mistake":"","practice_question":"","practice_answer":""}]}

Questions:
${questions}`;

const norm = questionKey;

/**
 * Writes the breakdown for each question of a paper that has none yet, or every question that the
 * teacher has not edited when `payload.rewrite` is set. A teacher's edited breakdown is never replaced.
 */
export async function writeBreakdown({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const rewrite = (job.payload as { rewrite?: boolean } | null)?.rewrite === true;
  const { data: paper } = await admin.from("papers").select("board, title").eq("id", job.paper_id).single();
  const { data: qs } = await admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme, topic, breakdown").eq("paper_id", job.paper_id).order("order_index");
  if (!qs?.length) throw new Error("This paper has no questions yet");
  const todo = qs.filter((q) => { const b = readBreakdown(q.breakdown); return !b || (rewrite && !b.edited); });
  if (!todo.length) return { questions: 0 };

  const out = await callModel({
    teacherId: job.teacher_id, jobId: job.id, kind: "write_breakdown", role: "Breakdown", model: PAPER_MODELS.breakdown,
    system: "You are an experienced GCSE science teacher. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT(paper?.board ?? "GCSE", JSON.stringify(todo.map(({ id: _id, breakdown: _b, ...q }) => { const notes = examinerNotesFor(q, paper); return notes.length ? { ...q, examiner_notes: notes } : q; }))) }],
    schema: writeBreakdownSchema,
    maxTokens: Math.min(32000, 1000 + todo.length * 450),
  });
  const byNum = new Map(out.questions.map((x) => [norm(x.number), x]));
  let written = 0;
  for (const q of todo) {
    const x = byNum.get(norm(q.number));
    if (!x) continue;
    const b: Breakdown = {
      steps: x.steps.map(tidyFeedback).filter(Boolean).slice(0, 4),
      model_answer: x.model_answer.trim(),
      mistake: tidyFeedback(x.mistake),
      practice_question: x.practice_question.trim(),
      practice_answer: x.practice_answer.trim(),
      edited: false,
    };
    // A teacher may have edited it while the request ran; their version wins.
    if (await editedSince(admin, q.id)) continue;
    const { error } = await admin.from("questions").update({ breakdown: b }).eq("id", q.id);
    if (error) throw new Error("Couldn't save the breakdown");
    written++;
  }
  return { questions: written };
}

async function editedSince(admin: Admin, questionId: string): Promise<boolean> {
  const { data } = await admin.from("questions").select("breakdown").eq("id", questionId).single();
  return readBreakdown(data?.breakdown)?.edited === true;
}

/**
 * Queues a breakdown for a paper unless one is already queued or running. Called when marking starts,
 * so the breakdowns are ready before the first student's feedback is written.
 */
export async function queueBreakdownIfNeeded(admin: Admin, teacherId: string, paperId: string): Promise<boolean> {
  const { data: qs } = await admin.from("questions").select("breakdown").eq("paper_id", paperId);
  if (!qs?.length || qs.every((q) => readBreakdown(q.breakdown))) return false;
  const { data: busy } = await admin.from("ai_jobs").select("id").eq("paper_id", paperId).eq("kind", "write_breakdown").in("status", ["queued", "running"]).limit(1);
  if (busy?.length) return false;
  const { error } = await admin.from("ai_jobs").insert({ teacher_id: teacherId, paper_id: paperId, kind: "write_breakdown", payload: {} });
  return !error;
}
