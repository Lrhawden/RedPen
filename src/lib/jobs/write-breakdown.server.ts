import { callModel } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { writeBreakdownSchema } from "../ai/schemas";
import { feedbackWritingText, tidyFeedback } from "../feedback-style";
import { hasSlipParts, readBreakdown, type Breakdown } from "../feedback-tailoring";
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
- practice_answer: the answer to the practice question, printed on an answer slip for a classmate who marks it. Give each point that earns a mark followed by its marks, as "2H2 + O2 → 2H2O (1)". For a calculation, give the working line then the answer with its unit. Where students often give a near miss that does not earn the mark, add a last line "Not: ..." naming it.
- explainer: the science idea a student needs for this question and its practice question, in two or three short sentences (about 40 words), written to the student. Teach the idea. Do not give the answer to the practice question.
- explainer_deep: the same idea in more depth (about 100 words): what a full-mark answer to this question needs, point by point, as a short paragraph written to the student. Do not copy the model answer.
- practice_starter: the opening words of a good answer to the practice question, ending with "...", that help a weaker student start without giving the answer away.
- question_starter: the opening words of a good answer to this question, ending with "...", that help a weaker student start without giving the answer away.
- key_words: three to six key words or short phrases that a full-mark answer to this question uses.
- mark_points: what full marks looks like on this question, as lines a 14-year-old can mark a classmate's answer from. This replaces the exam board's wording on the answer slip, so leave out every general statement about how answers are credited.
  For a question marked point by point: one line per marking point, in plain words, ending with its marks, as "Mitochondria: where respiration happens and energy is released (1)". Where the mark scheme lets the student choose ("any two from"), say so in the first line, as "Any two of these, 1 mark each:".
  For a question marked in levels: one line per level, top level first, saying in plain words what an answer at that level does, as "5 to 6 marks: a full method in order, measuring the volume of acid, the mass of zinc and the temperature before and after, then repeating with the stronger acid". Then up to four lines of the points that move an answer up, each starting "Look for:".
  For multiple choice: the letter and the option text, then "(1)".
  At most eight lines. Every point must come from the mark scheme.
Use the mark scheme as the authority. Do not invent marking points.
Where a question has examiner_notes (what exam board examiners saw students get wrong on this topic in past series), base the mistake on them when one fits this question.
HOW TO WRITE (it is printed and handed to the student)
${feedbackWritingText()}
Return only JSON: {"questions":[{"number":"","steps":[""],"model_answer":"","mistake":"","practice_question":"","practice_answer":"","explainer":"","explainer_deep":"","practice_starter":"","question_starter":"","key_words":[""],"mark_points":[""]}]}

Questions:
${questions}`;

const norm = questionKey;

/**
 * Writes the breakdown for each question of a paper that has none yet, or every question that the
 * teacher has not edited when `payload.rewrite` is set. A teacher's edited breakdown is never replaced.
 * A breakdown written before the "Try it again" explainers or the answer slips' marking points existed (or
 * edited by the teacher before then) has only the missing parts added: everything it already has is kept.
 */
export async function writeBreakdown({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const rewrite = (job.payload as { rewrite?: boolean } | null)?.rewrite === true;
  const { data: paper } = await admin.from("papers").select("board, title").eq("id", job.paper_id).single();
  const { data: qs } = await admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme, topic, breakdown").eq("paper_id", job.paper_id).order("order_index");
  if (!qs?.length) throw new Error("This paper has no questions yet");
  const todo = qs.filter((q) => { const b = readBreakdown(q.breakdown); return !b || (rewrite && !b.edited) || !hasSlipParts(b); });
  const replace = (value: unknown) => { const b = readBreakdown(value); return !b || (rewrite && !b.edited); };
  if (!todo.length) return { questions: 0 };

  const out = await callModel({
    teacherId: job.teacher_id, jobId: job.id, kind: "write_breakdown", role: "Breakdown", model: PAPER_MODELS.breakdown,
    system: "You are an experienced GCSE science teacher. Reply with JSON only.",
    parts: [{ type: "text", text: PROMPT(paper?.board ?? "GCSE", JSON.stringify(todo.map(({ id: _id, breakdown: _b, ...q }) => { const notes = examinerNotesFor(q, paper); return notes.length ? { ...q, examiner_notes: notes } : q; }))) }],
    schema: writeBreakdownSchema,
    maxTokens: Math.min(32000, 1000 + todo.length * 900),
  });
  const byNum = new Map(out.questions.map((x) => [norm(x.number), x]));
  let written = 0;
  for (const q of todo) {
    const x = byNum.get(norm(q.number));
    if (!x) continue;
    const added = {
      explainer: tidyFeedback(x.explainer),
      explainer_deep: tidyFeedback(x.explainer_deep),
      practice_starter: x.practice_starter.trim(),
      question_starter: x.question_starter.trim(),
      key_words: x.key_words.map((k) => k.trim()).filter(Boolean).slice(0, 6),
      mark_points: x.mark_points.map((l) => l.trim()).filter(Boolean).slice(0, 12),
    };
    let b: Breakdown;
    if (replace(q.breakdown)) {
      b = {
        steps: x.steps.map(tidyFeedback).filter(Boolean).slice(0, 4),
        model_answer: x.model_answer.trim(),
        mistake: tidyFeedback(x.mistake),
        practice_question: x.practice_question.trim(),
        practice_answer: x.practice_answer.trim(),
        ...added,
        edited: false,
      };
      // A teacher may have edited it while the request ran; their version wins.
      if (await editedSince(admin, q.id)) continue;
    } else {
      // Only the missing parts are added, onto the breakdown as it stands now (the teacher may have edited it meanwhile).
      const { data } = await admin.from("questions").select("breakdown").eq("id", q.id).single();
      const now = readBreakdown(data?.breakdown);
      if (!now || hasSlipParts(now)) continue;
      const keep = (have: string, fresh: string) => have.trim() ? have : fresh;
      const keepList = (have: string[], fresh: string[]) => have.some((x) => x.trim()) ? have : fresh;
      b = {
        ...now,
        explainer: keep(now.explainer, added.explainer),
        explainer_deep: keep(now.explainer_deep, added.explainer_deep),
        practice_starter: keep(now.practice_starter, added.practice_starter),
        question_starter: keep(now.question_starter, added.question_starter),
        key_words: keepList(now.key_words, added.key_words),
        mark_points: keepList(now.mark_points, added.mark_points),
      };
    }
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
  if (!qs?.length || qs.every((q) => hasSlipParts(readBreakdown(q.breakdown)))) return false;
  const { data: busy } = await admin.from("ai_jobs").select("id").eq("paper_id", paperId).eq("kind", "write_breakdown").in("status", ["queued", "running"]).limit(1);
  if (busy?.length) return false;
  const { error } = await admin.from("ai_jobs").insert({ teacher_id: teacherId, paper_id: paperId, kind: "write_breakdown", payload: {} });
  return !error;
}
