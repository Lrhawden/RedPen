import { callModel } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { writeBreakdownSchema } from "../ai/schemas";
import { feedbackWritingText, tidyFeedback } from "../feedback-style";
import { EXTENSION_LADDER, EMPTY_BREAKDOWN, addMissingParts, breakdownGroups, hasSheetParts, readBreakdown, type Breakdown } from "../feedback-tailoring";
import { examinerNotesFor } from "../examiner-notes";
import type { Admin, JobContext } from "./types";
import { paperLevelGuidance, teacherFor, type PaperLevel } from "../paper-level";
import { paperLevelColumns } from "./paper-level.server";
import { questionKey } from "../question-number";

/** Room for one question's breakdown in the reply: about 250 words of teaching, four extension questions and their answers. */
const TOKENS_PER_QUESTION = 1400;

/** The extension ladder, as the owner's EduAdapt question breakdowns word it (EXTENSION_LADDER, feedback-tailoring.ts). */
const LADDER_RULES = [
  "Recall: the key fact or term from this breakdown, asked as a short question of its own (a little easier than the printed question).",
  "Same level: what the printed question asks, in a new but familiar situation.",
  "Apply: the same idea with one small change, such as different numbers, the equation rearranged, or a reason for the answer.",
  "Stretch: the same idea one step further (explain why, predict what happens, or compare two cases this breakdown describes). Never a new concept.",
];

const PROMPT = (board: string, level: PaperLevel, questions: string) => `You are ${teacherFor(level)} writing a question-by-question breakdown of a ${board} paper.
It is printed on a student's feedback sheet for the questions the student lost marks on, without the question paper beside it, so each part must make sense on its own. The student reads the breakdown, then answers the extension questions overleaf from what it taught.
For each question return:
- explainer: the science idea a student needs for this question, in two or three short sentences (about 40 words), written to the student. Teach the idea, and say in plain words what any technical term means.
- steps: two to four short steps a student follows to answer this question. Each step is one short sentence. For a 1-mark question, one or two steps.
- key_facts: one to three facts or terms this question rests on, each as "Term: what it means", as "Isotope: atoms with the same number of protons and different numbers of neutrons". One for a 1-mark question.
- mistake: the one mistake that most often loses marks on this question, and what to do instead. One or two sentences.
- model_answer: an answer that earns full marks on this mark scheme, written as a strong student would write it, each point that earns a mark followed by its marks, as "2H₂ + O₂ → 2H₂O (1)". For a calculation, the working line then the answer with its unit. For multiple choice, the letter and the option text, then one sentence on why the most tempting wrong option is wrong. For a question marked in levels, a top-level answer in full sentences.
- key_words: three to six key words or short phrases that a full-mark answer to this question uses.
- practice_question: one new question on the same idea at the same level, which the student can answer in a line or two. Do not reuse this question's numbers or wording.
- practice_answer: the answer to the practice question. Give each point that earns a mark followed by its marks.
- extension_questions: exactly ${LADDER_RULES.length} new questions, with no answers in them. They are the student's next step after reading this breakdown, so the breakdown must lead straight into them. Build them as a ladder, each no more than one small step harder than the one before:
${LADDER_RULES.map((r, i) => `  ${i + 1}. ${r}`).join("\n")}
- extension_answers: the answer to each extension question, in the same order, as short as the question needs and in this breakdown's own words, each point that earns a mark followed by its marks. For a calculation, the working line then the answer with its unit. They are printed on an answer slip for a classmate who marks them.
WHO IT IS FOR
${paperLevelGuidance(level)}
EXTENSION QUESTIONS
- Each question has one right answer, which a classmate can mark from the answer slip. Name what you are asking for with its key term: write "Which subatomic particle is there the same number of in every atom of one element?", never "What is the same in every atom of one element?", which several different answers would fit.
- Use the key terms from this breakdown's key facts in the questions and in the answers, so the student practises reading and writing them.
- Every extension question must be answerable from what this breakdown gives the student: its explainer, steps, key facts, mistake and model answer. Never rely on a fact, term, equation or idea that is not written there. If a question needs one, add it to the explainer or the key facts, or change the question.
- Stay on the idea the printed question tests. No different topic, later lesson or other part of the specification.
- Keep the printed question's skill: a calculation uses the same equation as the steps, and a multiple-choice question is followed by short written questions about the same options, not new multiple-choice questions.
- Use the paper's situation, or one a student meets every day. One or two sentences each, at most 170 characters.
- The student does not have the question paper. Never point at a figure, table or option letter without saying what it shows: write "One option says iodine is a gas at 50 °C", never "Explain why option A is wrong".
- Calculation questions use different numbers from each other and from the printed question, and give different answers. If one asks for rounding, the unrounded answer must need rounding. Work each answer out yourself before writing the question.
- A "student's wrong answer" shows one real mistake and is otherwise correct (H₂ + Cl₂ → H₂Cl₂, never an equation that is also unbalanced).
- Use "Explain" only when a reason is wanted. Do not write "even though" stems. Say "more concentrated", never "stronger", for an acid.
- Check each one: could a student who has read only this breakdown answer it? If not, add what is missing to the explainer or the key facts, or change the question.
Use the mark scheme as the authority. Do not invent marking points.
Where a question has examiner_notes (what exam board examiners saw students get wrong on this topic in past series), base the mistake on them when one fits this question.
HOW TO WRITE (it is printed and handed to the student)
${feedbackWritingText()}
Return only JSON: {"questions":[{"number":"","explainer":"","steps":[""],"key_facts":[""],"mistake":"","model_answer":"","key_words":[""],"practice_question":"","practice_answer":"","extension_questions":[""],"extension_answers":[""]}]}

Questions:
${questions}`;

const norm = questionKey;

/**
 * Writes the breakdown for each question of a paper that has none yet, or every question that the
 * teacher has not edited when `payload.rewrite` is set. A teacher's edited breakdown is never replaced.
 * A breakdown written before the explainer or the extension questions existed (or edited by the teacher
 * before then) has only the missing parts added: everything it already has is kept (addMissingParts).
 * A long paper is written in parts at once (breakdownGroups), so no one reply has to hold fifty questions.
 */
export async function writeBreakdown({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const rewrite = (job.payload as { rewrite?: boolean } | null)?.rewrite === true;
  const { data: paper } = await admin.from("papers").select("board, title, tier").eq("id", job.paper_id).single();
  const level = { tier: paper?.tier ?? null, ...(await paperLevelColumns(admin, job.paper_id)) };
  const { data: qs } = await admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme, topic, breakdown").eq("paper_id", job.paper_id).order("order_index");
  if (!qs?.length) throw new Error("This paper has no questions yet");
  const todo = qs.filter((q) => { const b = readBreakdown(q.breakdown); return !b || (rewrite && !b.edited) || !hasSheetParts(b); });
  const replace = (value: unknown) => { const b = readBreakdown(value); return !b || (rewrite && !b.edited); };
  if (!todo.length) return { questions: 0 };

  const parts = await Promise.all(breakdownGroups(todo).map((group) => callModel({
    teacherId: job.teacher_id, jobId: job.id, kind: "write_breakdown", role: "Breakdown", model: PAPER_MODELS.breakdown,
    system: `You are ${teacherFor(level)}. Reply with JSON only.`,
    parts: [{ type: "text", text: PROMPT(paper?.board ?? "GCSE", level, JSON.stringify(group.map(({ id: _id, breakdown: _b, ...q }) => { const notes = examinerNotesFor(q, paper); return notes.length ? { ...q, examiner_notes: notes } : q; }))) }],
    schema: writeBreakdownSchema,
    maxTokens: 1000 + group.length * TOKENS_PER_QUESTION,
  })));
  const byNum = new Map(parts.flatMap((out) => out.questions).map((x) => [norm(x.number), x]));
  let written = 0;
  for (const q of todo) {
    const x = byNum.get(norm(q.number));
    if (!x) continue;
    // One line each, as the paper page edits them one per line.
    const oneLine = (l: string) => l.replace(/\s*\n\s*/g, " ").trim();
    const list = (xs: string[], max: number) => xs.map((l) => l.trim()).filter(Boolean).slice(0, max);
    const fresh: Breakdown = {
      ...EMPTY_BREAKDOWN,
      steps: x.steps.map(tidyFeedback).filter(Boolean).slice(0, 4),
      model_answer: x.model_answer.trim(),
      mistake: tidyFeedback(x.mistake),
      practice_question: x.practice_question.trim(),
      practice_answer: x.practice_answer.trim(),
      explainer: tidyFeedback(x.explainer),
      key_words: list(x.key_words, 6),
      key_facts: list(x.key_facts, 3),
      // Questions and answers are kept in step: an answer with no question is dropped, never moved up.
      extension_questions: x.extension_questions.map(oneLine).slice(0, EXTENSION_LADDER.length),
      extension_answers: x.extension_answers.map(oneLine).slice(0, EXTENSION_LADDER.length),
    };
    let b: Breakdown;
    if (replace(q.breakdown)) {
      b = fresh;
      // A teacher may have edited it while the request ran; their version wins.
      if (await editedSince(admin, q.id)) continue;
    } else {
      // Only the missing parts are added, onto the breakdown as it stands now (the teacher may have edited it meanwhile).
      const { data } = await admin.from("questions").select("breakdown").eq("id", q.id).single();
      const now = readBreakdown(data?.breakdown);
      if (!now || hasSheetParts(now)) continue;
      b = addMissingParts(now, fresh);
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
  if (!qs?.length || qs.every((q) => hasSheetParts(readBreakdown(q.breakdown)))) return false;
  const { data: busy } = await admin.from("ai_jobs").select("id").eq("paper_id", paperId).eq("kind", "write_breakdown").in("status", ["queued", "running"]).limit(1);
  if (busy?.length) return false;
  const { error } = await admin.from("ai_jobs").insert({ teacher_id: teacherId, paper_id: paperId, kind: "write_breakdown", payload: {} });
  return !error;
}
