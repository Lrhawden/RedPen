import { callModel, callModelMeta, type Part } from "../ai/call-model.server";
import { modelsFor, markingModeFor, type MarkingMode, type ModelProfile, type ProfileModels } from "../ai/profiles";
import { standardNeedsSceptic } from "../marking-policy";
import { feedbackSchema, markScriptSchema, refereeSchema } from "../ai/schemas";
import { boardRulesText, PRECEDENCE, RIGOUR, rigourOf, ROLES, TRANSCRIPT_NOTE, type MarkerRole, type Rigour } from "../ai/rules";
import { maxSentences, maxWords } from "../ai/retry";
import { autoMcq, isAutoMcq, type AutoMcqDecision } from "../auto-answers";
import { calcCheck } from "../calcCheck";
import { clampMarks, effectiveMarks, resolveMarks, reviewReasons, scriptTotals, verdictFor, type Pass, type Verdict } from "../resolveMarks";
import { image } from "./read-page.server";
import type { Admin, JobContext } from "./types";

const norm = (s: string) => s.replace(/[\s()]/g, "").toLowerCase();

interface Q { id: string; number: string; max_marks: number; type: string | null; question_text: string; mark_scheme: string }
interface Ans { id: string; question_id: string; transcription: string; reading_status: string; reading_flags: string[]; teacher_marks: number | null; marks: number | null; exam_marks: number | null; reason: string | null; needs_review: boolean; calc_check: string }
interface Ctx { scriptId: string; teacherId: string; board: string; rigour: Rigour; profile: ModelProfile; mode: MarkingMode; models: ProfileModels; qs: Q[]; ans: Map<string, Ans>; guide: Map<string, { concept: string; accept: string[]; reject: string[]; keywords: string[]; approved: boolean }> }

/** Loads everything marking needs. Student names are never loaded. */
async function load(admin: Admin, scriptId: string): Promise<Ctx> {
  const { data: s } = await admin.from("scripts").select("id, teacher_id, model_profile, marking_mode, assessments(paper_id, papers(board), classes(rigour))").eq("id", scriptId).single();
  const a = s?.assessments as unknown as { paper_id: string; papers: { board: string | null }; classes: { rigour: string } } | null;
  if (!s || !a) throw new Error("Script not found");
  const { data: qs } = await admin.from("questions").select("id, number, max_marks, type, question_text, mark_scheme").eq("paper_id", a.paper_id).order("order_index");
  if (!qs?.length) throw new Error("The paper has no questions");
  const [{ data: ans }, { data: g }] = await Promise.all([
    admin.from("answers").select("id, question_id, transcription, reading_status, reading_flags, teacher_marks, marks, exam_marks, reason, needs_review, calc_check").eq("script_id", scriptId),
    admin.from("scheme_guidance").select("question_id, concept, accept, reject, keywords, approved").in("question_id", qs.map((q) => q.id)),
  ]);
  return {
    scriptId, teacherId: s.teacher_id, board: a.papers.board ?? "AQA", rigour: rigourOf(a.classes.rigour),
    profile: s.model_profile === "economy" ? "economy" : "premium", mode: markingModeFor(s.marking_mode), models: modelsFor(s.model_profile), qs,
    ans: new Map((ans ?? []).map((x) => [x.question_id, x as Ans])),
    guide: new Map((g ?? []).map((x) => [x.question_id, x])),
  };
}

const header = (c: Ctx) => `BOARD RULES (${c.board}), apply throughout:\n${boardRulesText(c.board)}\nRIGOUR FOR THIS CLASS: ${RIGOUR[c.rigour].mark}`;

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

const MARKERS: { role: MarkerRole; key: "markerA" | "markerB" }[] = [
  { role: "Strict", key: "markerA" }, { role: "Meaning", key: "markerB" },
];

type MarkOut = { marks: number; exam_marks: number; verdict: Verdict; reason: string; calc: { substitution: string; stated_answer: string } | null };

/** Final write for one answer once its marks are settled. */
function finalRow(c: Ctx, q: Q, a: Ans, r: { marks: number; exam_marks: number; reason: string; agreement: string; unsure: boolean; calc: string }) {
  const calcFail = r.calc === "fail" && r.marks >= q.max_marks;
  const reasons = [...reviewReasons({ refereed: r.agreement === "refereed", unsure: r.unsure, type: q.type, reading: a.reading_status, calcFail }), ...a.reading_flags];
  return {
    marks: r.marks, exam_marks: r.exam_marks, reason: maxWords(r.reason, 25), agreement: r.agreement,
    verdict: verdictFor(r.marks, q.max_marks, a.transcription),
    calc_check: calcFail ? "fail" : r.calc === "pass" ? "pass" : "na",
    review_reasons: reasons, needs_review: reasons.length > 0,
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
    return { number: q.number, max_marks: q.max_marks, type: q.type, question_text: q.question_text, mark_scheme: q.mark_scheme, idea_rewarded: g?.concept ?? "", also_accept: g?.accept ?? [], do_not_accept: g?.reject ?? [], key_words: g?.keywords ?? [], guidance_approved: !!g?.approved };
  });
}

export async function markScript({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const c = await load(admin, job.script_id);
  const qs = c.qs.filter((q) => c.ans.has(q.id));
  const auto = autoDecisions(qs, c.ans);
  const markable = qs.filter((q) => !["not_found", "blank_auto"].includes(c.ans.get(q.id)!.reading_status) && !auto.has(q.id));
  const sharedFor = (scope: Q[]) => `${header(c)}
${PRECEDENCE}
${TRANSCRIPT_NOTE}
For every question give two marks:
- marks: the mark at this class's rigour
- exam_marks: what a ${c.board} examiner would award applying the board rules strictly
At exam-strict rigour these are the same. exam_marks can never be higher than marks.
- Blank answer in a visible answer area: verdict "unattempted", 0 marks. Missing and automatically handled areas are excluded before marking.
- Unreadable, or genuinely unsure which marking points are met: verdict "unsure" with your best-estimate marks.
- verdict describes marks: "correct" = full marks, "partial" = some marks, "incorrect" = attempted but 0.
- Marks are whole numbers from 0 to max_marks.
- reason: at most 25 words naming the marking points awarded and missed.
- Include calc only for calculation questions: the equation, substitution exactly as written, stated final answer and unit. Omit calc otherwise.
QUESTIONS, MARK SCHEME AND GUIDANCE
${JSON.stringify(guidance(c, scope))}
Return only JSON, every question number exactly once:
{"answers":[{"number":"","marks":0,"exam_marks":0,"verdict":"","reason":"","calc":{"equation":"","substitution":"","stated_answer":"","stated_unit":""}}]}`;
  const initialMarkers = c.mode === "quick" ? MARKERS.slice(0, 1) : MARKERS;
  const sceptic = { role: "Sceptic" as const, key: "markerA" as const };
  const answerIds = markable.map((q) => c.ans.get(q.id)!.id);
  const { data: before } = answerIds.length ? await admin.from("passes").select("answer_id, role").eq("job_id", job.id).eq("pass_type", "mark").in("answer_id", answerIds) : { data: [] };

  const runMarker = async (m: typeof MARKERS[number] | typeof sceptic, scope: Q[]) => {
    if (!scope.length) return;
    const scopeIds = scope.map((q) => c.ans.get(q.id)!.id);
    const saved = (before ?? []).filter((p) => p.role === m.role);
    if (saved.length === scope.length && new Set(saved.map((p) => p.answer_id)).size === scope.length && scopeIds.every((id) => saved.some((p) => p.answer_id === id))) return;
    const transcripts = scope.map((q) => { const a = c.ans.get(q.id)!; return { number: q.number, student_wrote: a.transcription, reading: a.reading_status }; });
    const images = await cropsFor(admin, c, scope.filter((q) => q.type === "graph_diagram").map((q) => q.id), "Images are attached only for graph/diagram questions.");
    const prompt = `${sharedFor(scope)}\n${ROLES[m.role]}\nTHIS STUDENT'S TRANSCRIPT\n${JSON.stringify(transcripts)}`;
    const meta = await callModelMeta({
      teacherId: c.teacherId, jobId: job.id, kind: "mark_script", role: m.role, model: m.role === "Sceptic" ? c.models.sceptic : c.models[m.key], profile: c.profile,
      system: "You are a careful GCSE science examiner. Reply with JSON only.",
      parts: [{ type: "text", text: prompt }, ...images], schema: markScriptSchema,
      maxTokens: Math.min(7000, 2 * (200 + scope.reduce((n, q) => n + (q.type === "calculation" ? 240 : 160), 0))), imageDetail: "low",
    });
    const byNum = new Map(meta.data.answers.map((x) => [norm(x.number), x]));
    const rows = scope.map((q) => {
      const x = byNum.get(norm(q.number));
      const { marks, exam_marks } = clampMarks(x?.marks ?? 0, x?.exam_marks ?? 0, q.max_marks);
      return { teacher_id: c.teacherId, job_id: job.id, answer_id: c.ans.get(q.id)!.id, pass_type: "mark", role: m.role, model: meta.model, marks, exam_marks,
        verdict: x?.verdict ?? "unsure", reason: maxWords(x?.reason ?? "This marker did not return this question.", 25), raw: { calc: q.type === "calculation" ? x?.calc ?? null : null } };
    });
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "mark").eq("role", m.role).in("answer_id", scopeIds);
    await admin.from("passes").insert(rows);
  };

  await Promise.all(initialMarkers.map((m) => runMarker(m, markable)));
  let scepticScope: Q[] = [];
  if (c.mode === "thorough") {
    scepticScope = markable;
    await runMarker(sceptic, scepticScope);
  } else if (c.mode === "standard" && markable.length) {
    const { data: firstPasses } = await admin.from("passes").select("answer_id, role, marks, exam_marks, verdict, reason").eq("job_id", job.id).eq("pass_type", "mark").in("answer_id", answerIds).in("role", ["Strict", "Meaning"]);
    scepticScope = markable.filter((q) => {
      const id = c.ans.get(q.id)!.id;
      const ps = (firstPasses ?? []).filter((p) => p.answer_id === id).map((p) => ({ marks: p.marks ?? 0, exam_marks: p.exam_marks ?? 0, verdict: (p.verdict ?? "unsure") as Verdict, reason: p.reason ?? "" }));
      return standardNeedsSceptic(ps);
    });
    await runMarker(sceptic, scepticScope);
  }

  const ruleRows: Record<string, unknown>[] = [];
  for (const q of qs) {
    const a = c.ans.get(q.id)!;
    if (a.reading_status === "blank_auto") {
      const reason = "No new ink compared with the blank paper.";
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
  for (const q of markable) for (const m of [...initialMarkers, ...(scepticScope.some((x) => x.id === q.id) ? [sceptic] : [])]) {
    const p = (markerPasses ?? []).find((x) => x.answer_id === c.ans.get(q.id)!.id && x.role === m.role);
    if (!p) throw new Error(`Marker ${m.role} did not complete`);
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
    const r = resolveMarks(ps as Pass[], a.reading_status);
    if (r.dispute) {
      disputes++;
      await admin.from("answers").update({ calc_check: calc, marks: null, exam_marks: null, verdict: null, agreement: null }).eq("id", a.id);
      continue;
    }
    await admin.from("answers").update(finalRow(c, q, a, { ...r, unsure: ps.some((p) => p.verdict === "unsure"), calc })).eq("id", a.id);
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
    const images = await cropsFor(admin, c, disputed.filter((q) => ["unclear", "differ", "illegible"].includes(c.ans.get(q.id)!.reading_status)).map((q) => q.id), "Use the images only to settle what was written, not what the student meant.");
    const shared = `${header(c)}
${PRECEDENCE}
${TRANSCRIPT_NOTE}
Give marks (at this rigour) and exam_marks (strict ${c.board} standard; never higher than marks).
Reasons must be at most 25 words and name the marker view upheld and why.
QUESTIONS, MARK SCHEME AND GUIDANCE
${JSON.stringify(guidance(c, disputed))}
Return only JSON: {"answers":[{"number":"","marks":0,"exam_marks":0,"verdict":"","reason":""}]}`;
    const prompt = `${shared}\nYOUR ROLE: SENIOR EXAMINER SETTLING MARKER DISAGREEMENTS. If you still cannot decide, use verdict 'unsure'.\nTHIS STUDENT'S DISPUTED ANSWERS AND MARKER VIEWS\n${JSON.stringify(list)}`;
    const refMeta = await callModelMeta({ teacherId: c.teacherId, jobId: job.id, kind: "referee", role: "Referee", model: c.models.referee, profile: c.profile,
      system: "You are a senior GCSE science examiner. Reply with JSON only.", parts: [{ type: "text", text: prompt }, ...images], schema: refereeSchema,
      maxTokens: Math.min(5000, 2 * (200 + disputed.length * 140)), imageDetail: "low" });
    const byNum = new Map(refMeta.data.answers.map((x) => [norm(x.number), x]));
    const rows: Record<string, unknown>[] = [];
    for (const q of disputed) {
      const a = c.ans.get(q.id)!; const x = byNum.get(norm(q.number));
      const own = (passes ?? []).filter((p) => p.answer_id === a.id);
      const fallback = own.reduce((m, p) => ((p.marks ?? 0) < (m.marks ?? 0) ? p : m), own[0] ?? { marks: 0, exam_marks: 0 });
      const { marks, exam_marks } = clampMarks(x?.marks ?? fallback.marks ?? 0, x?.exam_marks ?? fallback.exam_marks ?? 0, q.max_marks);
      const reason = maxWords(x?.reason ?? "The referee did not return this question.", 25);
      rows.push({ teacher_id: c.teacherId, job_id: job.id, answer_id: a.id, pass_type: "referee", role: "Referee", model: refMeta.model, marks, exam_marks, verdict: x?.verdict ?? "unsure", reason });
      await admin.from("answers").update(finalRow(c, q, a, { marks, exam_marks, reason, agreement: "refereed", unsure: !x || x.verdict === "unsure" || own.some((p) => p.verdict === "unsure"), calc: a.calc_check })).eq("id", a.id);
    }
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "referee").in("answer_id", disputed.map((q) => c.ans.get(q.id)!.id));
    await admin.from("passes").insert(rows as never);
  }
  await admin.from("scripts").update({ status: "feedback" }).eq("id", c.scriptId);
  await admin.from("ai_jobs").insert({ teacher_id: c.teacherId, script_id: c.scriptId, paper_id: job.paper_id, kind: "feedback", payload: {} });
  return { refereed: disputed.length };
}

export async function feedback({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const c = await load(admin, job.script_id);
  const qs = c.qs.filter((q) => c.ans.has(q.id));
  const auto = autoDecisions(qs, c.ans);
  const markable = qs.filter((q) => !["not_found", "blank_auto"].includes(c.ans.get(q.id)!.reading_status) && !auto.has(q.id));
  const items = markable.filter((q) => effectiveMarks(c.ans.get(q.id)!, c.rigour).exam_marks < q.max_marks).map((q) => {
    const a = c.ans.get(q.id)!;
    return { number: q.number, student_answer: a.transcription, ...effectiveMarks(a, c.rigour), max_marks: q.max_marks, examiner_reason: a.reason ?? "" };
  });
  const shared = `FEEDBACK STYLE: ${RIGOUR[c.rigour].feedback}
For each supplied question return:
- feedback: at most two sentences in direct 'you' voice saying what was missing or wrong and exactly how to fix it. For calculations, show the missed step. Don't just repeat the mark scheme.
- keyword: if the wording was imprecise, the precise scientific term(s) to use; otherwise "".
Also return www (2 points) and ebi (2 points), each at most 20 words, naming the question and physics idea where relevant.
FULL QUESTIONS, MARK SCHEME AND GUIDANCE
${JSON.stringify(guidance(c, markable))}
Return only JSON: {"questions":[{"number":"","feedback":"","keyword":""}],"www":["",""],"ebi":["",""]}`;
  const prompt = `${shared}\nYOUR ROLE: GCSE SCIENCE TEACHER WRITING SHORT, KIND, PRECISE PRINTED FEEDBACK.\nTHIS STUDENT'S ANSWERS BELOW FULL EXAM MARKS\n${JSON.stringify(items)}`;
  let out: { questions: { number: string; feedback: string; keyword: string }[]; www: string[]; ebi: string[] } = { questions: [], www: [], ebi: [] };
  if (items.length) out = await callModel({ teacherId: c.teacherId, jobId: job.id, kind: "feedback", role: "Feedback", model: c.models.feedback, profile: c.profile,
    system: "You write short, kind, precise feedback for students. Reply with JSON only.", parts: [{ type: "text", text: prompt }], schema: feedbackSchema,
    maxTokens: Math.min(4000, 2 * (200 + items.length * 100)) });
  const byNum = new Map(out.questions.map((x) => [norm(x.number), x]));
  for (const q of qs) {
    const a = c.ans.get(q.id)!; const x = byNum.get(norm(q.number));
    if (a.reading_status === "not_found" || a.reading_status === "blank_auto") {
      await admin.from("answers").update({ feedback: "", keyword: "" }).eq("id", a.id);
      continue;
    }
    const d = auto.get(q.id);
    if (d) {
      await admin.from("answers").update({ feedback: d.marks ? "" : `Correct option is ${d.correct}.`, keyword: "" }).eq("id", a.id);
      continue;
    }
    const full = effectiveMarks(a, c.rigour).exam_marks >= q.max_marks;
    await admin.from("answers").update({ feedback: full ? "" : maxSentences(x?.feedback ?? "", 2), keyword: full ? "" : x?.keyword ?? "" }).eq("id", a.id);
  }
  const www = out.www.length ? out.www.slice(0, 2).map((x) => maxWords(x, 20)).join("\n") : "Your strongest work met the full exam standard.";
  const ebi = out.ebi.length ? out.ebi.slice(0, 2).map((x) => maxWords(x, 20)).join("\n") : "Keep using the same careful exam technique.";
  await admin.from("script_feedback").upsert({ script_id: c.scriptId, teacher_id: c.teacherId, www, ebi });
  await finishScript(admin, c.scriptId, c.rigour);
  return { questions: qs.length };
}

export async function finishScript(admin: Admin, scriptId: string, rigour: string) {
  const [{ data: ans }, { data: jobs }] = await Promise.all([
    admin.from("answers").select("marks, exam_marks, teacher_marks, needs_review").eq("script_id", scriptId),
    admin.from("ai_jobs").select("id").eq("script_id", scriptId),
  ]);
  const ids = (jobs ?? []).map((j) => j.id);
  const { count } = ids.length ? await admin.from("ai_calls").select("id", { count: "exact", head: true }).in("job_id", ids) : { count: 0 };
  await admin.from("scripts").update({ ...scriptTotals(ans ?? [], rigour), ai_requests: count ?? 0, status: "marked", error: null }).eq("id", scriptId);
}
