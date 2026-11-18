import { callModel } from "../ai/call-model.server";
import { PAPER_MODELS } from "../ai/profiles";
import { expandSchemeSchema, type ExpandScheme } from "../ai/schemas";
import { mergeGuidance } from "../scheme-merge";
import { examinerNotesFor } from "../examiner-notes";
import type { JobContext } from "./types";
import { JobCancelledError, watchCancellation } from "./cancellation";

const PROMPT = (board: string, focus: string, questions: string) => `You are a senior GCSE science examiner preparing a standardisation guide for ${board} marking. For each question part, expand the mark scheme so other markers apply it consistently to unusually worded answers.
For each question return:
- concept: the physics idea(s) each marking point rewards, in one or two sentences
- accept: up to 8 alternative student wordings that should earn a marking point, including informal but scientifically correct phrasings, the everyday descriptions a student gives of the same idea, and correct reverse arguments. Where the part is worth more than one mark and a wording earns only some of them, say so in brackets, e.g. "it gets bigger (first mark only)"
- reject: up to 4 answers students commonly give that earn NO marks at all for this part, each followed by the reason in brackets. Only two kinds of answer belong here: one whose science is wrong, and one the mark scheme's own notes refuse. An answer that is incomplete, loosely worded, in everyday language or missing a reason does not belong here: it still earns the marking points it meets, so put it in accept with what it earns, or leave it out. Never list an answer that meets any marking point. If nothing fits, return []
- keywords: the precise scientific terms an examiner expects, essential ones first
Never contradict the mark scheme's own allow / ignore / do not accept notes. Do not invent new marking points, and do not ask for more than the mark scheme asks for.
A mark scheme line starting "Mark scheme note:" says the question paper gives the part a different number of marks from the mark scheme. Leave that to the markers: do not add a marking point to fill the extra marks.
Where a question has examiner_notes (what exam board examiners credited and refused on this topic in past series), use them to choose accept and reject wordings, as long as they fit this mark scheme.
${focus}
Return only JSON: {"questions":[{"number":"","concept":"","accept":[],"reject":[],"keywords":[]}]}

Questions:
${questions}`;

export async function expandScheme({ admin, job }: JobContext) {
  if (!job.paper_id) throw new Error("Job has no paper");
  const watcher = await watchCancellation(async () => {
    const { data, error } = await admin.from("ai_jobs").select("status").eq("id", job.id).maybeSingle();
    if (error) throw new Error("Couldn't check expansion status");
    return data?.status ?? null;
  });
  try {
  watcher.signal.throwIfAborted();
  const { data: paper } = await admin.from("papers").select("board, title").eq("id", job.paper_id).single();
  const { data: qs } = await admin
    .from("questions")
    .select("id, number, max_marks, type, question_text, mark_scheme, topic")
    .eq("paper_id", job.paper_id)
    .order("order_index");
  if (!qs?.length) throw new Error("This paper has no questions yet");
  const board = paper?.board ?? "GCSE";
  const qJson = JSON.stringify(qs.map(({ id: _id, ...q }) => { const notes = examinerNotesFor(q, paper); return notes.length ? { ...q, examiner_notes: notes } : q; }));

  const run = (role: "expandA" | "expandB", focus: string) =>
    callModel({
      teacherId: job.teacher_id,
      jobId: job.id,
      kind: "expand_scheme",
      role,
      model: PAPER_MODELS[role],
      system: "You are an experienced GCSE examiner. Reply with JSON only.",
      parts: [{ type: "text", text: PROMPT(board, focus, qJson) }],
      schema: expandSchemeSchema,
      maxTokens: 32000,
      signal: watcher.signal,
    });
  const results = await Promise.allSettled([
    run("expandA", "Cover the range of correct wordings a mixed-ability class would produce."),
    run("expandB", "Focus especially on the borderline answers students commonly write. For each, decide whether it meets a marking point: if it does it goes in accept, with what it earns; only an answer that earns nothing because its science is wrong goes in reject."),
  ]);
  const ok = results.filter((r): r is PromiseFulfilledResult<ExpandScheme> => r.status === "fulfilled").map((r) => r.value);
  watcher.signal.throwIfAborted();
  if (ok.length === 0) throw (results[0] as PromiseRejectedResult).reason;

  const { data: existing } = await admin.from("scheme_guidance").select("*").in("question_id", qs.map((q) => q.id));
  const byQ = new Map((existing ?? []).map((g) => [g.question_id, g]));
  const rows = qs.map((q) => {
    const passes = ok.flatMap((r) => r.questions.filter((x) => x.number === q.number)).map((x) => ({
      concept: x.concept,
      accept: x.accept.slice(0, 8),
      reject: x.reject.slice(0, 4),
      keywords: x.keywords,
    }));
    const ex = byQ.get(q.id);
    const merged = mergeGuidance(ex ?? null, passes);
    return { question_id: q.id, teacher_id: job.teacher_id, ...merged, approved: false, approved_at: null };
  });
  const { data: saved, error } = await admin.rpc("save_expanded_scheme", { p_job_id: job.id, p_rows: rows });
  if (error) throw new Error("Couldn't save the expanded scheme");
  if (!saved) throw new JobCancelledError();
  return { questions: rows.length, passes: ok.length };
  } finally { watcher.dispose(); }
}
