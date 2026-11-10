import { callModelMeta, type Part } from "../ai/call-model.server";
import { readPageSchema } from "../ai/schemas";
import { modelsFor, markingModeFor } from "../ai/profiles";
import { combineReadings, type Reading } from "../combineReadings";
import { needsSecondReader } from "../reader-policy";
import type { Admin, JobContext } from "./types";

const LAYOUT_TEMPLATE = "Each image is one question's answer area, labelled above it.";
const LAYOUT_WHOLE = "Each page is split into two images, the top part then the bottom part, which overlap slightly. Don't repeat text that appears in both.";
const FOCUS_B = "Take extra care with numbers, decimal points, powers of ten, units and symbols. Flag anything that could be read two ways.";

const PROMPT = (layout: string) => `You are transcribing a student's handwritten exam answers. You are NOT marking. You have deliberately not been given the correct answers or the mark scheme: write down exactly what the student wrote, mistakes included.
${layout}
RULES
- Copy exactly. Keep wrong numbers, wrong or missing units, spelling mistakes and missing words. Never correct, tidy or complete anything, even if you can see what they meant.
- Numbers: copy digit by digit, including decimal points, minus signs and digit spacing (e.g. "360 000"). Write powers as 15^2 or 3.0 x 10^-3. Keep the symbols the student used (×, ÷, =, Ω, μ, ½).
- Put each line of working on its own line (use \n).
- If a character or word could be read two ways, give both in square brackets with a slash, e.g. [7/1] or [reflection/refraction]. If you can't read it at all, write [?].
- Crossed-out work: leave it out if the student replaced it. If it was crossed out and not replaced, write it as ~~like this~~.
- Diagrams, graphs, ticks, circled options and drawings: describe them briefly in square brackets, e.g. [graph: straight line through origin, 5 points plotted] or [ticked box: C].
- Printed text from the exam paper is not the student's answer; ignore it.
- Never write out a student's name or any other personal details, even if written on the page.
- answer_area_visible: true only when the question's printed answer space is visible, even if it is empty. Use false when the question or its answer area is absent, cropped away, or from the wrong page.
- Blank answer: use "" only when answer_area_visible is true and the visible answer space is empty.
- legibility: "clear", "some_uncertain" or "illegible".
Return only JSON: {"answers":[{"number":"","text":"","legibility":"clear","answer_area_visible":true}]}`;

const norm = (s: string) => s.replace(/[\s()]/g, "").toLowerCase();

export async function image(admin: Admin, path: string): Promise<Part> {
  const { data, error } = await admin.storage.from("crops").download(path);
  if (error || !data) throw new Error("Couldn't read an answer image");
  const bytes = new Uint8Array(await data.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: "image", base64: btoa(bin), mime: "image/jpeg" };
}

/** Defence in depth: strip the student's own name if a reader wrote it anyway. Names never go to the model. */
function redact(text: string, names: string[]) {
  let t = text;
  for (const n of names) if (n.length >= 3) t = t.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "[name]");
  return t;
}

interface Payload { template_page_number?: number | null; script_page_id?: string; top_path?: string; bottom_path?: string }
type Reader = { role: string; key: "readerA" | "readerB"; focus: string };
type Question = { id: string; number: string; order_index: number; type: string | null };
type Answer = { id: string; question_id: string; transcription_edited: boolean; reading_status: string };
type ScopeResult = { model: string; map: Map<string, Reading> };
const A: Reader = { role: "Reader A", key: "readerA", focus: "" };
const B: Reader = { role: "Reader B", key: "readerB", focus: FOCUS_B };

export async function readPage({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const p = job.payload as unknown as Payload;
  const { data: script } = await admin.from("scripts").select("id, student_id, assessment_id, model_profile, marking_mode, assessments(paper_id, papers(layout_mode))").eq("id", job.script_id).single();
  if (!script?.assessments) throw new Error("Script not found");
  const a = script.assessments as unknown as { paper_id: string; papers: { layout_mode: string } };
  const profile = script.model_profile === "economy" ? "economy" : "premium";
  const mode = markingModeFor(script.marking_mode);
  const models = modelsFor(profile);
  const template = a.papers.layout_mode === "template";
  const [{ data: questions }, { data: answers }, { data: student }, { data: regions }] = await Promise.all([
    admin.from("questions").select("id, number, order_index, type").eq("paper_id", a.paper_id).order("order_index"),
    admin.from("answers").select("id, question_id, transcription_edited, reading_status").eq("script_id", script.id),
    script.student_id ? admin.from("students").select("first_name, last_name").eq("id", script.student_id).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("question_regions").select("question_id, page_number, questions!inner(paper_id)").eq("questions.paper_id", a.paper_id),
  ]);
  if (!questions?.length) throw new Error("The paper has no questions");
  const qById = new Map(questions.map((q) => [q.id, q]));
  const ansByQ = new Map((answers ?? []).map((x) => [x.question_id, x as Answer]));
  const { data: checkpoints } = await admin.from("passes").select("answer_id, role, model, transcription, raw").eq("job_id", job.id).eq("pass_type", "read");

  const content: Part[] = [];
  const partsByQ = new Map<string, Part[]>();
  let expected: Question[] = [];
  const flagged = new Set<string>();
  if (template) {
    const { data: crops } = await admin.from("answer_crops").select("question_id, region_index, image_path, flags").eq("script_id", script.id).eq("page_number", p.template_page_number ?? -1);
    const list = (crops ?? []).filter((c) => c.image_path && qById.has(c.question_id) && ansByQ.get(c.question_id)?.reading_status !== "blank_auto")
      .sort((x, y) => qById.get(x.question_id)!.order_index - qById.get(y.question_id)!.order_index || (x.region_index ?? 0) - (y.region_index ?? 0));
    for (const c of list) {
      const q = qById.get(c.question_id)!;
      if (c.flags.length && !(c.flags.length === 1 && c.flags[0] === "auto_blank")) flagged.add(c.question_id);
      const parts = partsByQ.get(q.id) ?? [];
      parts.push({ type: "text", text: `Question ${q.number}:${(c.region_index ?? 0) > 0 ? ` (part ${(c.region_index ?? 0) + 1})` : ""}` });
      parts.push(await image(admin, c.image_path!));
      partsByQ.set(q.id, parts);
    }
    for (const q of questions) content.push(...(partsByQ.get(q.id) ?? []));
    const ids = new Set(list.map((c) => c.question_id));
    const regionIds = new Set((regions ?? []).filter((r) => r.page_number === p.template_page_number && ansByQ.get(r.question_id)?.reading_status !== "blank_auto").map((r) => r.question_id));
    expected = questions.filter((q) => (ids.has(q.id) || regionIds.has(q.id)) && ansByQ.get(q.id)?.reading_status !== "blank_auto");
  } else {
    if (!p.top_path || !p.bottom_path) throw new Error("Page images missing");
    content.push(await image(admin, p.top_path), await image(admin, p.bottom_path));
    content.push({ type: "text", text: `Question numbers on this paper: ${questions.map((q) => q.number).join(", ")}. Only include questions answered on this page.` });
    expected = questions.filter((q) => ansByQ.get(q.id)?.reading_status !== "blank_auto");
  }

  const names = student ? [student.first_name, student.last_name] : [];
  const outputMap = (out: { answers: { number: string; text: string; legibility: "clear" | "some_uncertain" | "illegible"; answer_area_visible: boolean }[] }) => {
    const m = new Map<string, Reading>();
    for (const x of out.answers) m.set(norm(x.number), { text: redact(x.text, names), legibility: x.legibility, answerAreaVisible: x.answer_area_visible });
    return m;
  };
  const savedScope = (role: string, scope: Question[]): ScopeResult | null => {
    if (!scope.length) return { model: "", map: new Map() };
    const rows = (checkpoints ?? []).filter((x) => x.role === role);
    if (scope.some((q) => !rows.some((x) => x.answer_id === ansByQ.get(q.id)?.id))) return null;
    const map = new Map<string, Reading>();
    let model = "";
    for (const q of scope) {
      const row = rows.find((x) => x.answer_id === ansByQ.get(q.id)?.id);
      const raw = row?.raw as { legibility?: Reading["legibility"]; answer_area_visible?: boolean } | null;
      if (!row || !raw?.legibility) return null;
      model = row.model ?? "";
      map.set(norm(q.number), { text: row.transcription ?? "", legibility: raw.legibility, answerAreaVisible: raw.answer_area_visible ?? false });
    }
    return { model, map };
  };

  const runScope = async (parts: Part[], layout: string, scope: Question[], suffix: string, reader: Reader): Promise<ScopeResult> => {
    const role = `${reader.role}${suffix}`;
    const saved = savedScope(role, scope);
    if (saved) return saved;
    if (!scope.length) return { model: "", map: new Map<string, Reading>() };
    const meta = await callModelMeta({
      teacherId: job.teacher_id, jobId: job.id, kind: "read_page", role: reader.key, model: models[reader.key], profile,
      system: "You transcribe handwriting exactly. Reply with JSON only.",
      parts: [{ type: "text", text: PROMPT(layout) }, { type: "text", text: `READER ROLE\n${reader.focus}` }, ...parts],
      schema: readPageSchema, maxTokens: Math.min(4000, 2 * (150 + scope.length * 100)), imageDetail: "low",
    });
    const map = outputMap(meta.data);
    const ids = scope.map((q) => ansByQ.get(q.id)?.id).filter((x): x is string => !!x);
    await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "read").eq("role", role).in("answer_id", ids);
    const rows = scope.map((q) => {
      const answer = ansByQ.get(q.id)!;
      const reading = map.get(norm(q.number));
      return { teacher_id: job.teacher_id, job_id: job.id, answer_id: answer.id, pass_type: "read", role, model: meta.model, transcription: reading?.text ?? "", raw: { legibility: reading?.legibility ?? "illegible", answer_area_visible: reading?.answerAreaVisible ?? false } };
    });
    if (rows.length) await admin.from("passes").insert(rows);
    return { model: meta.model, map };
  };

  const first = content.length ? await runScope(content, template ? LAYOUT_TEMPLATE : LAYOUT_WHOLE, expected, "", A) : { model: "", map: new Map<string, Reading>() };
  let byReader = [first.map];
  let secondScope: Question[] = [];
  if (mode !== "quick") {
    secondScope = profile === "premium" ? expected : expected.filter((q) => (template || first.map.has(norm(q.number))) && needsSecondReader(q, first.map.get(norm(q.number))));
    const secondParts = template
      ? secondScope.flatMap((q) => partsByQ.get(q.id) ?? [])
      : [...content.slice(0, 2), { type: "text" as const, text: `Locate and read only these questions: ${secondScope.map((q) => q.number).join(", ")}. Do not return other questions.` }];
    if (secondScope.length) {
      const second = await runScope(secondParts, template ? LAYOUT_TEMPLATE : LAYOUT_WHOLE, secondScope, "", B);
      byReader.push(second.map);
    }
  }

  const readingsFor = (q: Question, maps: Map<string, Reading>[]) => maps.map((m) => m.get(norm(q.number)));
  const fallback = template ? expected.filter((q) => {
    const c = combineReadings(...(readingsFor(q, byReader) as [Reading?, Reading?]));
    return flagged.has(q.id) || c.status === "not_found" || c.status === "illegible";
  }) : [];

  if (fallback.length && p.top_path && p.bottom_path) {
    const wholeImages = [await image(admin, p.top_path), await image(admin, p.bottom_path)];
    const wholeParts = (scope: Question[]): Part[] => [
      ...wholeImages,
      { type: "text", text: `Locate only these questions by their printed question numbers: ${scope.map((q) => q.number).join(", ")}. Read each from its printed answer area. If its answer area is not visible, return answer_area_visible false.` },
    ];
    const fallbackA = await runScope(wholeParts(fallback), LAYOUT_WHOLE, fallback, " (whole page)", A);
    const mergedA = new Map(first.map);
    for (const q of fallback) {
      const key = norm(q.number);
      mergedA.delete(key);
      const found = fallbackA.map.get(key);
      if (found) mergedA.set(key, found);
    }
    byReader[0] = mergedA;
    const secondFallback = fallback.filter((q) => secondScope.some((s) => s.id === q.id));
    if (secondFallback.length) {
      const fallbackB = await runScope(wholeParts(secondFallback), LAYOUT_WHOLE, secondFallback, " (whole page)", B);
      const mergedB = new Map(byReader[1] ?? []);
      for (const q of secondFallback) {
        const key = norm(q.number);
        mergedB.delete(key);
        const found = fallbackB.map.get(key);
        if (found) mergedB.set(key, found);
      }
      byReader[1] = mergedB;
    }
  }

  let updated = 0;
  for (const q of expected) {
    const ans = ansByQ.get(q.id);
    if (!ans || ans.reading_status === "blank_auto") continue;
    const rs = readingsFor(q, byReader);
    if (!template && rs.every((r) => !r || r.answerAreaVisible === false)) continue;
    if (ans.transcription_edited) continue;
    const c = combineReadings(...(rs as [Reading?, Reading?]));
    const usedFallback = fallback.some((x) => x.id === q.id);
    await admin.from("answers").update({
      transcription: c.main, alt_transcription: c.alt, reading_status: c.status,
      reading_flags: usedFallback ? ["located on whole page — check"] : [],
    }).eq("id", ans.id).eq("transcription_edited", false);
    updated++;
  }
  return { answers: updated, whole_page_fallback: fallback.length, second_reader_answers: secondScope.length };
}

/** After a read_page job: move the script on once every read_page job is done. */
export async function afterReadPage(admin: Admin, scriptId: string) {
  const { data: jobs } = await admin.from("ai_jobs").select("status").eq("script_id", scriptId).eq("kind", "read_page");
  if (!jobs?.length || jobs.some((j) => j.status !== "done")) return;
  const { data: moved } = await admin.from("scripts").update({ status: "marking", error: null }).eq("id", scriptId).eq("status", "reading").select("id, teacher_id, assessment_id");
  const s = moved?.[0];
  if (!s) return;
  const { data: a } = await admin.from("assessments").select("paper_id").eq("id", s.assessment_id).single();
  await admin.from("ai_jobs").insert({ teacher_id: s.teacher_id, script_id: s.id, paper_id: a?.paper_id ?? null, kind: "mark_script", payload: {} });
}

export async function failReadPage(admin: Admin, scriptId: string) {
  await admin.from("scripts").update({ status: "error", error: "We couldn't read some pages of this script. Press Retry to try again." }).eq("id", scriptId);
}
