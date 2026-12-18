import type { z } from "zod";
import { callModel, callModelMeta, type Part } from "../ai/call-model.server";
import { markingOutputTokens } from "../ai/output-limits";
import { guidanceForFeedback, markerRolePart, scopedMarkingSuffix, sharedMarkingPrefix, studentMarkingPart } from "../marking-prompt";
import { MARKING_MODELS } from "../ai/profiles";
import type { ReasoningEffort } from "../ai/models";
import { isExtendedAnswer, markersFor, markingDepth, type Depth } from "../question-depth";
import { sampledQuestion } from "../review-sample";
import { feedbackSchema, markScriptSchema, refereeSchema } from "../ai/schemas";
import { boardRulesText, classNote, GUIDANCE_NOTE, IMAGE_ANSWER_NOTE, PRECEDENCE, RIGOUR, rigourOf, ROLES, TEACHER_RULING_NOTE, TRANSCRIPT_NOTE, type MarkerRole, type Rigour } from "../ai/rules";
import { guidanceWordings } from "../answer-similarity";
import { maxWords } from "../ai/retry";
import { answerStrings, feedbackWritingText, guardFeedback, tidyFeedback } from "../feedback-style";
import { chooseFeedbackQuestions, feedbackLimit, feedbackParts, feedbackPriority, feedbackStyle, retryTargets } from "../feedback-tailoring";
import { effectiveReadingAge, readingAgeGuidance } from "../reading-age";
import { paperLevelGuidance, type PaperLevel } from "../paper-level";
import { paperLevelColumns } from "./paper-level.server";
import { autoMcq, isAutoMcq, type AutoMcqDecision } from "../auto-answers";
import { calcCheck } from "../calcCheck";
import { clampMarks, effectiveMarks, resolveMarks, reviewReasons, scriptTotals, verdictFor, type Pass, type Verdict, marksDiffer } from "../resolveMarks";
import { image } from "./read-page.server";
import { TYPED_BLANK_REASON } from "../typed-answers";
import { examinerNotesFor } from "../examiner-notes";
import { DIFFERS_REASON, marksDifferALot, NOT_READ_REASON } from "../teacher-marks";
import type { Admin, JobContext } from "./types";
import { questionKey } from "../question-number";
import { withMarkTable } from "../mark-note";
import { lookAgain, MISREAD_REASON, NOT_READ_REASON as UNREAD_REASON, seenBlank, type LookReason } from "../misread";

const norm = questionKey;

interface Q { id: string; number: string; max_marks: number; type: string | null; question_text: string; mark_scheme: string; topic: string | null }
interface Ans { id: string; question_id: string; transcription: string; reading_status: string; reading_flags: string[]; teacher_marks: number | null; teacher_marks_status: string | null; marks: number | null; exam_marks: number | null; reason: string | null; needs_review: boolean; calc_check: string }
interface Ctx { scriptId: string; teacherId: string; board: string; paperTitle: string | null; inkChecked: boolean; rigour: Rigour; yearGroup: string | null; markedByTeacher: boolean; sampledQ: string | null; qs: Q[]; ans: Map<string, Ans>; guide: Map<string, { concept: string; accept: string[]; reject: string[]; keywords: string[]; approved: boolean }> }

/** Loads everything marking needs. Student names are never loaded. */
async function load(admin: Admin, scriptId: string): Promise<Ctx> {
  const { data: s } = await admin.from("scripts").select("id, teacher_id, student_id, assessment_id, assessments(paper_id, class_id, marked_by_teacher, papers(board, title, layout_mode), classes(rigour, year_group))").eq("id", scriptId).single();
  const a = s?.assessments as unknown as { paper_id: string; class_id: string; marked_by_teacher: boolean; papers: { board: string | null; title: string | null; layout_mode: string | null }; classes: { rigour: string; year_group?: string | null } } | null;
  if (!s || !a) throw new Error("Script not found");
  const { data: qs } = await admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme, topic").eq("paper_id", a.paper_id).order("order_index");
  if (!qs?.length) throw new Error("The paper has no questions");
  // Student ids only, for the random check of 6-mark answers (review-sample.ts). No names.
  const [{ data: ans }, { data: g }, { data: roster }] = await Promise.all([
    admin.from("answers").select("id, question_id, transcription, reading_status, reading_flags, teacher_marks, teacher_marks_status, marks, exam_marks, reason, needs_review, calc_check").eq("script_id", scriptId),
    admin.from("scheme_guidance").select("question_id, concept, accept, reject, keywords, approved").in("question_id", qs.map((q) => q.id)),
    admin.from("students").select("id").eq("class_id", a.class_id),
  ]);
  const sampledQ = sampledQuestion(s.assessment_id, s.student_id, (roster ?? []).map((x) => x.id), qs.filter((q) => isExtendedAnswer(q)).map((q) => q.id));
  return {
    scriptId, teacherId: s.teacher_id, board: a.papers.board ?? "AQA", paperTitle: a.papers.title, inkChecked: a.papers.layout_mode !== "whole_page", rigour: rigourOf(a.classes.rigour), yearGroup: a.classes.year_group ?? null, markedByTeacher: a.marked_by_teacher === true, sampledQ,
    qs,
    ans: new Map((ans ?? []).map((x) => [x.question_id, x as Ans])),
    guide: new Map((g ?? []).map((x) => [x.question_id, x])),
  };
}

const header = (c: Ctx) => { const cls = classNote(c.yearGroup); return `BOARD RULES (${c.board}), apply throughout:\n${boardRulesText(c.board)}\nRIGOUR FOR THIS CLASS: ${RIGOUR[c.rigour].mark}${cls ? `\n${cls}` : ""}`; };

/** Questions whose answer is on the page rather than in words: a marker is shown the image, not just a reader's caption. */
const markedFromImage = (q: Q) => q.type === "graph_diagram" || q.type === "multiple_choice";

/**
 * Why a marker should read this answer from its image (misread.ts): writing was found but nothing was
 * read, the answer is a lone number or letter, or a word is one letter from a word the mark scheme
 * wants. Tick-box and drawn answers are marked from the image anyway.
 */
function looksAgain(c: Ctx, q: Q): LookReason | null {
  const a = c.ans.get(q.id);
  if (!a || markedFromImage(q)) return null;
  const g = c.guide.get(q.id);
  return lookAgain(a, [q.mark_scheme, ...guidanceWordings(g?.accept), ...(g?.keywords ?? [])], c.inkChecked);
}
const LOOK_NOTE: Record<LookReason, string> = {
  not_read: "For the questions that follow, the scan shows writing in the answer space but the reader returned nothing, perhaps because it is faint. Read the answer in the image yourself and mark what the student wrote. Only if the image really shows no answer is it unattempted.",
  short: "For the questions that follow, the answer is a single number or letter, which is easy to misread (a 1 with a flag can look like a 4, an O like a 0). Read it in the image yourself and mark what the student wrote.",
  misread: "For the questions that follow, a word in the reading is one letter away from a word in the mark scheme, so the reader may have misread the handwriting. Read the answer in the image yourself and mark what the student wrote. Do not read a word as the mark scheme's word unless the handwriting shows it.",
  unclear: "For the questions that follow, the reader was not sure of the handwriting, and it did not know what the question was. Read the answer in the image yourself, knowing the question, and mark what the student wrote: where the reading and the image differ, the image is right. Do not read a word or number as the mark scheme's unless the handwriting shows it.",
};
/** The images for answers to read again, each group with its own note. */
async function lookAgainCrops(admin: Admin, c: Ctx, scope: Q[]): Promise<Part[]> {
  const parts: Part[] = [];
  for (const reason of ["not_read", "short", "misread", "unclear"] as const) parts.push(...await cropsFor(admin, c, scope.filter((q) => looksAgain(c, q) === reason).map((q) => q.id), LOOK_NOTE[reason]));
  return parts;
}

async function cropsFor(admin: Admin, c: Ctx, questionIds: string[], note: string): Promise<Part[]> {
  if (!questionIds.length) return [];
  const { data } = await admin.from("answer_crops").select("question_id, region_index, image_path").eq("script_id", c.scriptId).in("question_id", questionIds).order("region_index");
  const order = new Map(c.qs.map((q, i) => [q.id, i]));
  const sorted = [...(data ?? [])].sort((a, b) => (order.get(a.question_id) ?? 0) - (order.get(b.question_id) ?? 0) || (a.region_index ?? 0) - (b.region_index ?? 0));
  const parts: Part[] = [];
  for (const cr of sorted) {
    if (!cr.image_path) continue;
    const q = c.qs.find((x) => x.id === cr.question_id)!;
    parts.push({ type: "text", text: `Question ${q.number}:` }, await image(admin, cr.image_path));
  }
  return parts.length ? [{ type: "text", text: note }, ...parts] : [];
}

/**
 * One request to one marker. `callRole` is the name the request is logged under; the two Strict requests
 * (cheapest model for most answers, a stronger one for extended ones) are logged apart so their costs can be told apart.
 * `sharedAnswers` is for markers who are all given the same answers: the student's part of the request goes
 * before the role and is cached, so only the first of them pays full price for it.
 */
interface MarkerCall { role: MarkerRole; callRole: string; model: string; effort: ReasoningEffort; scope: Q[]; sharedAnswers?: boolean }

/** Marks the last part of a stretch as the end of what is cached. */
const cachedTo = (parts: Part[]): Part[] => parts.map((p, i) => (i === parts.length - 1 ? { ...p, cache: true } : p));

type MarkOut = { marks: number; exam_marks: number; verdict: Verdict; reason: string; calc: { substitution: string; stated_answer: string } | null };

/** Final write for one answer once its marks are settled. */
function finalRow(c: Ctx, q: Q, a: Ans, r: { marks: number; exam_marks: number; reason: string; agreement: string; unsure: boolean; calc: string; marksDiffered?: boolean; refereeSettled?: boolean; seenBlank?: boolean }) {
  const calcFail = r.calc === "fail" && r.marks >= q.max_marks;
  // Markers are shown the image of a tick-box or drawn answer, and of any answer lookAgain names (an unsure reading among them).
  const imageChecked = markedFromImage(q) || looksAgain(c, q) != null;
  const reasons = [...reviewReasons({ refereed: r.agreement === "refereed", ...(r.marksDiffered === undefined ? {} : { marksDiffered: r.marksDiffered }), ...(r.refereeSettled === undefined ? {} : { refereeSettled: r.refereeSettled }), imageChecked, extended: { differed: r.agreement !== "unanimous" && r.agreement !== "single", sampled: c.sampledQ === q.id }, unsure: r.unsure, type: isExtendedAnswer(q) ? "extended" : q.type, reading: a.reading_status, calcFail }), ...a.reading_flags,
    // On a teacher-marked script, an answer whose teacher mark could not be read is the teacher's to settle.
    ...(c.markedByTeacher && a.teacher_marks == null && (a.teacher_marks_status === "unsure" || a.transcription.trim()) ? [NOT_READ_REASON] : []),
    // An answer that lost marks and may have been misread is the teacher's to look at.
    // An unsure reading is already flagged as unclear handwriting, so it gets no second flag here.
    // An empty reading that every marker, reading the image, also found blank is a blank answer, not unread writing.
    ...(r.marks < q.max_marks && looksAgain(c, q) && looksAgain(c, q) !== "unclear" && !(looksAgain(c, q) === "not_read" && r.seenBlank) ? [looksAgain(c, q) === "not_read" ? UNREAD_REASON : MISREAD_REASON] : [])];
  return {
    marks: r.marks, exam_marks: r.exam_marks, reason: maxWords(r.reason, 25), agreement: r.agreement,
    verdict: verdictFor(r.marks, q.max_marks, a.transcription),
    calc_check: calcFail ? "fail" : r.calc === "pass" ? "pass" : "na",
    review_reasons: reasons, needs_review: reasons.length > 0,
  };
}

/** A teacher-marked answer whose mark was read off the page: that mark counts, and the AI only explains it. */
const markedOnPaper = (c: Ctx, q: Q) => { const a = c.ans.get(q.id)!; return c.markedByTeacher && a.teacher_marks != null && a.teacher_marks_status != null; };

/**
 * Final write for a teacher-marked answer: the AI's own blind mark and reason are kept for feedback,
 * the teacher's mark counts, and a large difference is listed for the teacher without asking for a review.
 */
function paperMarkedRow(q: Q, a: Ans, p: { marks: number; exam_marks: number; reason: string; verdict: Verdict }, calc: string) {
  const differs = marksDifferALot(a.teacher_marks!, p.marks, q.max_marks);
  return {
    marks: p.marks, exam_marks: p.exam_marks, reason: maxWords(p.reason, 25), agreement: "single",
    verdict: verdictFor(p.marks, q.max_marks, a.transcription), calc_check: calc === "pass" || calc === "fail" ? calc : "na",
    review_reasons: differs ? [DIFFERS_REASON] : [], needs_review: false,
  };
}

function autoDecisions(questions: Q[], answers: Map<string, Ans>) {
  const out = new Map<string, AutoMcqDecision>();
  for (const q of questions) {
    const d = autoMcq(q, answers.get(q.id)!);
    if (isAutoMcq(d)) out.set(q.id, d);
  }
  return out;
}

function guidance(c: Ctx, questions: Q[]) {
  return questions.map((q) => {
    const g = c.guide.get(q.id);
    // What exam board examiners say about this topic, on AQA physics papers only. It depends on the paper and the question, so the cached opening is unchanged per script.
    const notes = examinerNotesFor(q, { board: c.board, title: c.paperTitle });
    return { number: q.number, max_marks: q.max_marks, type: q.type, question_text: q.question_text, mark_scheme: withMarkTable(q.mark_scheme, q.max_marks), idea_rewarded: g?.concept ?? "", also_accept: guidanceWordings(g?.accept), do_not_accept: guidanceWordings(g?.reject), key_words: g?.keywords ?? [], guidance_approved: !!g?.approved, ...(notes.length ? { examiner_notes: notes } : {}) };
  });
}

/**
 * The system line comes before the cached opening in a request, so every marker must send the same one:
 * tested on the API, a request with another system line found nothing in the cache, while one at another
 * reasoning effort read the same entry.
 */
const MARKER_SYSTEM = "You are a careful GCSE science examiner. Reply with JSON only.";
export async function markScript({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const c = await load(admin, job.script_id);
  const qs = c.qs.filter((q) => c.ans.has(q.id));
  const auto = autoDecisions(qs, c.ans);
  const markable = qs.filter((q) => !["not_found", "blank_auto"].includes(c.ans.get(q.id)!.reading_status) && !auto.has(q.id));
  // The whole paper goes first and is identical for every script and marker, so it can be cached.
  // Only what follows it (which questions, which role, this student's answers) changes.
  // It is kept in the cache for an hour, not five minutes: a class is marked in bursts as its scripts finish
  // being read, and on one class each burst after the first had found the cache gone and paid to write it again.
  const shared = sharedMarkingPrefix({ header: header(c), precedence: PRECEDENCE, transcriptNote: TRANSCRIPT_NOTE, notes: [GUIDANCE_NOTE, IMAGE_ANSWER_NOTE, TEACHER_RULING_NOTE], board: c.board, guidance: guidance(c, c.qs) });
  // Each answer gets the markers its question calls for: one for a tick box or a one-word answer,
  // two for most, and a stronger model, three markers every time, for an extended answer.
  // A mark the teacher wrote on the page counts, so one marker is enough to say what was missed.
  const depth = new Map<string, Depth>(markable.map((q) => [q.id, markedOnPaper(c, q) ? "simple" : markingDepth(q, c.ans.get(q.id)!.reading_status)]));
  const at = (...depths: Depth[]) => markable.filter((q) => depths.includes(depth.get(q.id)!));
  const paperExtended = markable.filter((q) => markedOnPaper(c, q) && isExtendedAnswer(q));
  const answerIds = markable.map((q) => c.ans.get(q.id)!.id);
  const { data: before } = answerIds.length ? await admin.from("passes").select("answer_id, role").eq("job_id", job.id).eq("pass_type", "mark").in("answer_id", answerIds) : { data: [] };

  const runMarker = async (m: MarkerCall) => {
    if (!m.scope.length) return;
    const scopeIds = m.scope.map((q) => c.ans.get(q.id)!.id);
    // A retried job skips a marker whose answers were all saved by an earlier attempt.
    const saved = new Set((before ?? []).filter((p) => p.role === m.role).map((p) => p.answer_id));
    if (scopeIds.every((id) => saved.has(id))) return;
    const transcripts = m.scope.map((q) => { const a = c.ans.get(q.id)!; return { number: q.number, student_wrote: a.transcription, reading: a.reading_status }; });
    const images = [
      ...await cropsFor(admin, c, m.scope.filter(markedFromImage).map((q) => q.id), "Images are attached for graph, diagram and tick-box questions. For those, the image is the answer."),
      ...await lookAgainCrops(admin, c, m.scope),
    ];
    const numbers = m.scope.map((q) => q.number);
    const closing: Part[] = m.sharedAnswers
      ? [...cachedTo([{ type: "text", text: studentMarkingPart(numbers, transcripts) }, ...images]), { type: "text", text: markerRolePart(ROLES[m.role]) }]
      : [{ type: "text", text: scopedMarkingSuffix(ROLES[m.role], numbers, transcripts) }, ...images];
    const meta = await callModelMeta({
      teacherId: c.teacherId, jobId: job.id, kind: "mark_script", role: m.callRole, model: m.model, effort: m.effort,
      system: MARKER_SYSTEM,
      parts: [{ type: "text", text: shared, cache: "1h" }, ...closing], schema: markScriptSchema,
      maxTokens: markingOutputTokens(2 * (200 + m.scope.reduce((n, q) => n + (q.type === "calculation" ? 240 : 160), 0))),
    });
    const byNum = new Map(meta.data.answers.map((x) => [norm(x.number), x]));
    const rows = m.scope.map((q) => {
      const x = byNum.get(norm(q.number));
      const { marks, exam_marks } = clampMarks(x?.marks ?? 0, x?.exam_marks ?? 0, q.max_marks);
      return { teacher_id: c.teacherId, job_id: job.id, answer_id: c.ans.get(q.id)!.id, pass_type: "mark", role: m.role, model: meta.model, marks, exam_marks,
        verdict: x?.verdict ?? "unsure", reason: maxWords(x?.reason ?? "This marker did not return this question.", 25), raw: { calc: q.type === "calculation" ? x?.calc ?? null : null } };
    });
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "mark").eq("role", m.role).in("answer_id", scopeIds);
    await admin.from("passes").insert(rows);
  };

  // The three markers of an extended answer are given the same answers and images. One goes first and the
  // other two follow together, so the first writes the paper's opening and this student's part to the cache
  // once and the others read both; sent together, each of the three paid full price for the same image.
  const extendedMarkers = async () => {
    await runMarker({ role: "Strict", callRole: "Strict extended", model: MARKING_MODELS.extendedMarker, effort: "medium", scope: at("extended"), sharedAnswers: true });
    await Promise.all([
      runMarker({ role: "Meaning", callRole: "Meaning extended", model: MARKING_MODELS.extendedMeaning, effort: "low", scope: at("extended"), sharedAnswers: true }),
      // The Sceptic sees every extended answer and nothing else. An ordinary answer Strict and Meaning disagree on goes to the referee.
      runMarker({ role: "Sceptic", callRole: "Sceptic", model: MARKING_MODELS.sceptic, effort: "medium", scope: at("extended"), sharedAnswers: true }),
    ]);
  };
  await Promise.all([
    runMarker({ role: "Strict", callRole: "Strict", model: MARKING_MODELS.marker, effort: "low", scope: at("simple", "ordinary").filter((q) => !paperExtended.includes(q)) }),
    runMarker({ role: "Strict", callRole: "Strict teacher-marked extended", model: MARKING_MODELS.teacherMarkedExtended, effort: "low", scope: paperExtended }),
    runMarker({ role: "Meaning", callRole: "Meaning", model: MARKING_MODELS.meaning, effort: "low", scope: at("ordinary") }),
    extendedMarkers(),
  ]);

  const ruleRows: Record<string, unknown>[] = [];
  for (const q of qs) {
    const a = c.ans.get(q.id)!;
    if (a.reading_status === "blank_auto") {
      const reason = a.reason === TYPED_BLANK_REASON ? a.reason : "No new ink compared with the blank paper.";
      await admin.from("answers").update({ marks: 0, exam_marks: 0, verdict: "unattempted", reason, agreement: "single", review_reasons: [], needs_review: false, calc_check: "na" }).eq("id", a.id);
      ruleRows.push({ teacher_id: c.teacherId, job_id: job.id, answer_id: a.id, pass_type: "mark", role: "Rule", model: "rule", marks: 0, exam_marks: 0, verdict: "unattempted", reason });
      continue;
    }
    const d = auto.get(q.id);
    if (d) {
      const reason = d.reason;
      const verdict = d.marks === q.max_marks ? "correct" : "incorrect";
      const review_reasons = [...a.reading_flags];
      await admin.from("answers").update({ marks: d.marks, exam_marks: d.marks, verdict, reason, agreement: "single", review_reasons, needs_review: review_reasons.length > 0, calc_check: "na" }).eq("id", a.id);
      ruleRows.push({ teacher_id: c.teacherId, job_id: job.id, answer_id: a.id, pass_type: "mark", role: "Rule", model: "rule", marks: d.marks, exam_marks: d.marks, verdict, reason });
    }
  }
  if (ruleRows.length) {
    const ids = ruleRows.map((r) => r["answer_id"] as string);
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "mark").eq("role", "Rule").in("answer_id", ids);
    await admin.from("passes").insert(ruleRows as never);
  }

  const { data: markerPasses } = answerIds.length ? await admin.from("passes").select("answer_id, role, marks, exam_marks, verdict, reason, raw").eq("job_id", job.id).eq("pass_type", "mark").neq("role", "Rule").in("answer_id", answerIds) : { data: [] };
  const perQ = new Map<string, MarkOut[]>();
  for (const q of markable) for (const role of markersFor(depth.get(q.id)!)) {
    const p = (markerPasses ?? []).find((x) => x.answer_id === c.ans.get(q.id)!.id && x.role === role);
    if (!p) throw new Error(`Marker ${role} did not complete`);
    const raw = p.raw as { calc?: MarkOut["calc"] } | null;
    perQ.set(q.id, [...(perQ.get(q.id) ?? []), { marks: p.marks ?? 0, exam_marks: p.exam_marks ?? 0, verdict: (p.verdict ?? "unsure") as Verdict, reason: p.reason ?? "", calc: raw?.calc ?? null }]);
  }

  let disputes = 0;
  for (const q of qs) {
    const a = c.ans.get(q.id)!;
    if (a.reading_status === "not_found") {
      await admin.from("answers").update({ marks: null, exam_marks: null, verdict: "unsure", reason: "Answer not found. Check the scanned page and enter the reading or a teacher mark.", agreement: null, review_reasons: ["answer not found"], needs_review: true, calc_check: "na" }).eq("id", a.id);
      continue;
    }
    if (a.reading_status === "blank_auto" || auto.has(q.id)) continue;
    const ps = perQ.get(q.id)!;
    const calcSrc = ps.find((p) => p.calc?.substitution)?.calc;
    const calc = q.type === "calculation" && calcSrc ? calcCheck(calcSrc.substitution, calcSrc.stated_answer) : "na";
    if (markedOnPaper(c, q)) {
      await admin.from("answers").update(paperMarkedRow(q, a, ps[0]!, calc)).eq("id", a.id);
      continue;
    }
    const r = resolveMarks(ps as Pass[], a.reading_status);
    if (r.dispute) {
      disputes++;
      await admin.from("answers").update({ calc_check: calc, marks: null, exam_marks: null, verdict: null, agreement: null }).eq("id", a.id);
      continue;
    }
    await admin.from("answers").update(finalRow(c, q, a, { ...r, unsure: ps.some((p) => p.verdict === "unsure"), calc, seenBlank: seenBlank(ps.map((p) => p.verdict)) })).eq("id", a.id);
  }
  const next = disputes ? "referee" : "feedback";
  await admin.from("scripts").update({ status: disputes ? "refereeing" : "feedback" }).eq("id", c.scriptId);
  await admin.from("ai_jobs").insert({ teacher_id: c.teacherId, script_id: c.scriptId, paper_id: job.paper_id, kind: next, payload: {} });
  return { questions: qs.length, disputes };
}

export async function referee({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const c = await load(admin, job.script_id);
  const disputed = c.qs.filter((q) => {
    const a = c.ans.get(q.id);
    return a && a.marks == null && !["not_found", "blank_auto"].includes(a.reading_status) && !isAutoMcq(autoMcq(q, a));
  });
  if (disputed.length) {
    const { data: passes } = await admin.from("passes").select("answer_id, role, marks, exam_marks, verdict, reason").eq("pass_type", "mark").neq("role", "Rule").in("answer_id", disputed.map((q) => c.ans.get(q.id)!.id));
    const list = disputed.map((q) => {
      const a = c.ans.get(q.id)!;
      return { number: q.number, max_marks: q.max_marks, student_wrote: a.transcription, reading: a.reading_status,
        markers: (passes ?? []).filter((p) => p.answer_id === a.id).map(({ answer_id: _a, ...p }) => p) };
    });
    const images = await cropsFor(admin, c, disputed.filter((q) => markedFromImage(q) || looksAgain(c, q) != null || ["unclear", "differ", "illegible"].includes(c.ans.get(q.id)!.reading_status)).map((q) => q.id), "Use the images to settle what was written or drawn, not what the student meant.");
    // The referee is sent the rules and only the disputed questions' guidance, not the whole paper as the markers
    // are. Opening its request with the markers' cached opening was tried and cost accuracy: on the same 104
    // disputes it gave the teacher's mark 55 to 58% of the time, against 62% like this. So the wording stays as it
    // was, and only the rules, which are the same for every script of the class, are cached: the request is the
    // same text cut in two where the questions begin.
    const rules = `${header(c)}
${PRECEDENCE}
${TRANSCRIPT_NOTE}
${GUIDANCE_NOTE}
${IMAGE_ANSWER_NOTE}
${TEACHER_RULING_NOTE}
Give marks (at this rigour) and exam_marks (strict ${c.board} standard; never higher than marks).
Reasons must be at most 25 words and name the marker view upheld and why.
QUESTIONS, MARK SCHEME AND GUIDANCE
`;
    const disputedPart = `${JSON.stringify(guidance(c, disputed))}
Return only JSON: {"answers":[{"number":"","marks":0,"exam_marks":0,"verdict":"","reason":""}]}
YOUR ROLE: SENIOR EXAMINER SETTLING MARKER DISAGREEMENTS. If you still cannot decide, use verdict 'unsure'.
THIS STUDENT'S DISPUTED ANSWERS AND MARKER VIEWS
${JSON.stringify(list)}`;
    const refMeta = await callModelMeta({ teacherId: c.teacherId, jobId: job.id, kind: "referee", role: "Referee", model: MARKING_MODELS.referee,
      system: "You are a senior GCSE science examiner. Reply with JSON only.", schema: refereeSchema,
      parts: [{ type: "text", text: rules, cache: "1h" }, { type: "text", text: disputedPart }, ...images],
      maxTokens: markingOutputTokens(2 * (200 + disputed.length * 140)) });
    const byNum = new Map(refMeta.data.answers.map((x) => [norm(x.number), x]));
    const rows: Record<string, unknown>[] = [];
    for (const q of disputed) {
      const a = c.ans.get(q.id)!; const x = byNum.get(norm(q.number));
      const own = (passes ?? []).filter((p) => p.answer_id === a.id);
      const fallback = own.reduce((m, p) => ((p.marks ?? 0) < (m.marks ?? 0) ? p : m), own[0] ?? { marks: 0, exam_marks: 0 });
      const { marks, exam_marks } = clampMarks(x?.marks ?? fallback.marks ?? 0, x?.exam_marks ?? fallback.exam_marks ?? 0, q.max_marks);
      const reason = maxWords(x?.reason ?? "The referee did not return this question.", 25);
      rows.push({ teacher_id: c.teacherId, job_id: job.id, answer_id: a.id, pass_type: "referee", role: "Referee", model: refMeta.model, marks, exam_marks, verdict: x?.verdict ?? "unsure", reason });
      // Settled: the referee was sure and sided with one of the markers. A mark none of them gave is still the teacher's to check.
      const refereeSettled = !!x && x.verdict !== "unsure" && own.some((p) => (p.marks ?? 0) === marks);
      await admin.from("answers").update(finalRow(c, q, a, { marks, exam_marks, reason, agreement: "refereed", marksDiffered: marksDiffer(own), refereeSettled, unsure: !x || x.verdict === "unsure" || (!refereeSettled && own.some((p) => p.verdict === "unsure")), calc: a.calc_check, seenBlank: seenBlank([x?.verdict]) })).eq("id", a.id);
    }
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "referee").in("answer_id", disputed.map((q) => c.ans.get(q.id)!.id));
    await admin.from("passes").insert(rows as never);
  }
  await admin.from("scripts").update({ status: "feedback" }).eq("id", c.scriptId);
  await admin.from("ai_jobs").insert({ teacher_id: c.teacherId, script_id: c.scriptId, paper_id: job.paper_id, kind: "feedback", payload: {} });
  return { refereed: disputed.length };
}

/** The feedback choices the teacher made for this script's assessment (feedback-tailoring.ts). */
async function feedbackSettings(admin: Admin, scriptId: string) {
  // Only the reading ages are read from the student and class rows, never a name.
  const { data } = await admin.from("scripts").select("students(reading_age), assessments(paper_id, feedback_parts, feedback_limit, feedback_priority, classes(reading_age), papers(tier))").eq("id", scriptId).single();
  const a = data?.assessments as unknown as { paper_id: string; feedback_parts: string[] | null; feedback_limit: number | null; feedback_priority: string | null; classes: { reading_age: number | null } | null; papers: { tier: string | null } | null } | null;
  const st = data?.students as unknown as { reading_age: number | null } | null;
  // The paper's level (paper-level.ts) is the same for every script; a student's or a class's own reading age is said after it and wins.
  const level: PaperLevel = { tier: a?.papers?.tier ?? null, ...(a ? await paperLevelColumns(admin, a.paper_id) : {}) };
  return { parts: feedbackParts(a?.feedback_parts), limit: feedbackLimit(a?.feedback_limit), priority: feedbackPriority(a?.feedback_priority), readingAge: effectiveReadingAge(st?.reading_age, a?.classes?.reading_age), level };
}

export async function feedback({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const c = await load(admin, job.script_id);
  const settings = await feedbackSettings(admin, c.scriptId);
  const wantMissed = settings.parts.includes("missed"), wantKeyword = settings.parts.includes("keyword");
  const hintsOn = wantMissed && settings.parts.includes("hint"), wantRetry = settings.parts.includes("practice");
  const qs = c.qs.filter((q) => c.ans.has(q.id));
  const auto = autoDecisions(qs, c.ans);
  // Only questions the student lost marks on, and only as many as the teacher allows, in their order of priority.
  const answered = qs.filter((q) => !["not_found", "blank_auto"].includes(c.ans.get(q.id)!.reading_status));
  const candidates = answered.map((q) => ({ q, number: q.number, max_marks: q.max_marks, type: q.type, order: c.qs.indexOf(q), marks: effectiveMarks(c.ans.get(q.id)!, c.rigour).exam_marks }));
  const chosenList = chooseFeedbackQuestions(candidates, settings.limit, settings.priority);
  const chosen = new Set(chosenList.map((x) => x.q.id));
  const markable = answered.filter((q) => !auto.has(q.id));
  // A retry question is written only for the top one or two chosen questions the AI writes feedback on, to keep the reply short.
  const retryFor = new Set(wantRetry ? retryTargets(chosenList.filter((x) => !auto.has(x.q.id)), settings.priority).map((x) => x.q.id) : []);
  const styleOf = new Map(candidates.map((x) => [x.q.id, feedbackStyle(x.marks, x.max_marks, hintsOn)]));
  const items = markable.filter((q) => chosen.has(q.id)).map((q) => {
    const a = c.ans.get(q.id)!;
    return {
      number: q.number, student_answer: a.transcription, ...effectiveMarks(a, c.rigour), max_marks: q.max_marks, examiner_reason: a.reason ?? "",
      ...(markedOnPaper(c, q) ? { marks_from_teacher: true } : {}),
      ...(styleOf.get(q.id) === "hint" ? { style: "hint" } : {}),
      ...(retryFor.has(q.id) ? { retry: true } : {}),
    };
  });
  const perQuestion = [
    '- level: "task" where one piece of knowledge was wrong or missing; "process" where the method went wrong (no equation, no unit, a wrong conversion, a skipped step); "exam_technique" where the command word was not met (described when asked to explain, one point where two were asked for, no comparison when asked to compare).',
    wantMissed ? "- feedback: at most two sentences in direct 'you' voice saying what was missing or wrong and exactly how to fix it. For calculations, show the missed step. Don't just repeat the mark scheme." : '- feedback: always "".',
    ...(hintsOn ? ['  Where a question has "style": "hint", the student nearly had it: say where the error is and what to check, and do not state the answer, the missing word or the correct number. For example: "Your second step has an error in the units. Find it and correct it."'] : []),
    wantKeyword ? '- keyword: if the wording was imprecise, the precise scientific term(s) to use; otherwise "".' : '- keyword: always "".',
    ...(wantRetry ? [
      '- retry: only where a question has "retry": true, one short new question the student can answer in a line or two that tests the exact error they made, with different numbers or a different context from the original. Otherwise "".',
      '- retry_answer: the answer to the retry, for the teacher. Otherwise "".',
    ] : []),
  ].join("\n");
  const shape = `{"questions":[{"number":"","level":"","feedback":"","keyword":""${wantRetry ? ',"retry":"","retry_answer":""' : ""}}],"www":["",""],"ebi":["",""]}`;
  const shared = `FEEDBACK STYLE: ${RIGOUR[c.rigour].feedback}
For each supplied question return:
${perQuestion}
Where an answer has marks_from_teacher, its marks are the teacher's own and are final. Its examiner_reason is an AI marker's view and may not match: keep the feedback consistent with the teacher's marks.
Also return www (2 points) and ebi (2 points). Each point is one full sentence of at most 20 words with the question number inside the sentence, such as "In 6(b) you explained that chlorine kills bacteria." Do not start a point with a label and a colon. www points say only what the student got right.
For ebi, look first at the levels you gave. Where two or more questions share the same process or exam_technique problem, the first ebi point names that pattern and every question it showed in, such as "In 3(b) and 5(a) you gave the number without its unit. Write the unit every time." Only where there is no such pattern, an ebi point names the single biggest knowledge gap. Each ebi point names one thing to do differently and the science idea it rests on.
HOW TO WRITE (the feedback is printed and handed to the student, so it must read as a note their own teacher wrote)
${feedbackWritingText()}
WHO IT IS FOR
${paperLevelGuidance(settings.level)}
FULL QUESTIONS, MARK SCHEME AND GUIDANCE
${JSON.stringify(guidance(c, guidanceForFeedback(markable, items)))}
Return only JSON: ${shape}`;
  // The reading age belongs to this student, so it goes after the shared part, never into it.
  const reading = readingAgeGuidance(settings.readingAge);
  const prompt = `${shared}\nYOUR ROLE: SCIENCE TEACHER WRITING SHORT, KIND, PRECISE PRINTED FEEDBACK.${reading ? `\n${reading}` : ""}\nTHIS STUDENT'S ANSWERS BELOW FULL EXAM MARKS\n${JSON.stringify(items)}`;
  let out: z.infer<typeof feedbackSchema> = { questions: [], www: [], ebi: [] };
  if (items.length) out = await callModel({ teacherId: c.teacherId, jobId: job.id, kind: "feedback", role: "Feedback", model: MARKING_MODELS.feedback,
    system: "You write short, kind, precise feedback for students. Reply with JSON only.", parts: [{ type: "text", text: prompt }], schema: feedbackSchema,
    maxTokens: Math.min(4000, 2 * (200 + items.length * 100 + retryFor.size * 80)) });
  const byNum = new Map(out.questions.map((x) => [norm(x.number), x]));
  // The quality guard (feedback-style.ts) never calls the model again: it drops what fails and the sheet falls back.
  const issues: Record<string, number> = {};
  const count = (found: string[]) => { for (const f of found) issues[f] = (issues[f] ?? 0) + 1; };
  const cleared = { feedback: "", keyword: "", feedback_selected: false, feedback_level: null, retry: "", retry_answer: "" };
  for (const q of qs) {
    const a = c.ans.get(q.id)!; const x = byNum.get(norm(q.number));
    if (!chosen.has(q.id)) {
      await admin.from("answers").update(cleared).eq("id", a.id);
      continue;
    }
    const d = auto.get(q.id);
    if (d) {
      // A tick box has no working to hint at, so it keeps the correct option even in hint mode.
      await admin.from("answers").update({ ...cleared, feedback: wantMissed ? `The correct answer is ${d.correct}.` : "", feedback_selected: true, feedback_level: "task" }).eq("id", a.id);
      continue;
    }
    const style = styleOf.get(q.id) ?? "fix";
    const g = c.guide.get(q.id);
    const answers = style === "hint" ? answerStrings(q.mark_scheme, { accept: guidanceWordings(g?.accept), question: q.question_text, studentAnswer: a.transcription }) : [];
    const comment = guardFeedback(tidyFeedback(x?.feedback ?? ""), { field: "comment", style, answers });
    count(comment.issues);
    const retry = retryFor.has(q.id) ? guardFeedback(x?.retry ?? "", { field: "retry", original: q.question_text }) : { text: "", issues: [] };
    count(retry.issues);
    await admin.from("answers").update({
      feedback: wantMissed ? comment.text : "",
      keyword: wantKeyword ? x?.keyword ?? "" : "",
      feedback_selected: true,
      feedback_level: x?.level ?? null,
      retry: retry.text,
      retry_answer: retry.text ? (x?.retry_answer ?? "").trim() : "",
    }).eq("id", a.id);
  }
  // With nothing below full marks there is nothing specific to say, so the sheet prints no stock line in its place.
  const points = (list: string[]) => list.map(tidyFeedback).map((p) => { const r = guardFeedback(p, { field: "point" }); count(r.issues); return r.text; })
    .filter(Boolean).slice(0, 2).map((p) => maxWords(p, 20)).join("\n");
  const www = points(out.www), ebi = points(out.ebi);
  // Counts only, never content.
  if (Object.keys(issues).length) console.warn(`[feedback] quality guard: ${JSON.stringify(issues)}`);
  await admin.from("script_feedback").upsert({ script_id: c.scriptId, teacher_id: c.teacherId, www, ebi });
  await finishScript(admin, c.scriptId, c.rigour);
  return { questions: qs.length, chosen: chosen.size, retries: retryFor.size, guard: issues };
}

export async function finishScript(admin: Admin, scriptId: string, rigour: string) {
  const [{ data: ans }, { data: jobs }] = await Promise.all([
    admin.from("answers").select("marks, exam_marks, teacher_marks, teacher_marks_status, needs_review").eq("script_id", scriptId),
    admin.from("ai_jobs").select("id").eq("script_id", scriptId),
  ]);
  const ids = (jobs ?? []).map((j) => j.id);
  const { count } = ids.length ? await admin.from("ai_calls").select("id", { count: "exact", head: true }).in("job_id", ids) : { count: 0 };
  await admin.from("scripts").update({ ...scriptTotals(ans ?? [], rigour), ai_requests: count ?? 0, status: "marked", error: null }).eq("id", scriptId);
}
