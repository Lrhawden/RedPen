import { callModelMeta, type Part } from "../ai/call-model.server";
import { readPageSchema, teacherMarksSchema } from "../ai/schemas";
import { MARKING_MODELS } from "../ai/profiles";
import { combineReadings, type Reading } from "../combineReadings";
import { needsSecondReader } from "../reader-policy";
import { mergeReaderAnswers } from "../reading-merge";
import jpeg from "jpeg-js";
import { readingOutputTokens } from "../ai/output-limits";
import { cutRows, stripHalf, stripRows, type Where } from "../answer-band";
import { combinePageMarks, isColourScan, markingStyleText, MAX_EXAMPLES, removeRedInk, type InkCount, type PageMark } from "../teacher-marks";
import type { Admin, JobContext } from "./types";
import { questionKey } from "../question-number";
import { optionsForReader } from "../mcq-options";

const LAYOUT_TEMPLATE = "Each image is one question's answer area, labelled above it.";
const LAYOUT_WHOLE = "Each page is split into two images, the top part then the bottom part, which overlap slightly. Don't repeat text that appears in both.";
const FOCUS_B = "Take extra care with numbers, decimal points, powers of ten, units and symbols. Flag anything that could be read two ways.";

const LOCATE = `WHERE EACH QUESTION IS
For every answer also give "where": the image that shows that question part most completely (1 = top part, 2 = bottom part), and how far down that image the question part runs. Give "top" and "bottom" as percentages of that image's height: 0 is the top edge of the image, 50 is halfway down, 100 is the bottom edge. These are not pixel positions and can never be more than 100. Start at the first printed line of that question part and end just below its answer space.`;
const CONTEXT_NOTE = "CONTEXT ONLY: the next image is the end of the previous page of this student's paper, shown small. Use it only to work out which question continues onto the page you are transcribing, when that page does not print the question number itself. Do not transcribe anything from it, and do not count it when numbering the images.";
const PAGE_NOTE = "THE PAGE TO TRANSCRIBE: its top part, then its bottom part.";
const WHERE_EXAMPLE = ',"where":{"image":1,"top":0,"bottom":100}';

const PROMPT = (layout: string, locate = false) => `You are transcribing a student's handwritten exam answers. You are NOT marking. You have deliberately not been given the correct answers or the mark scheme: write down exactly what the student wrote, mistakes included.
${layout}
RULES
- Copy exactly. Keep wrong numbers, wrong or missing units, spelling mistakes and missing words. Never correct, tidy or complete anything, even if you can see what they meant.
- Numbers: copy digit by digit, including decimal points, minus signs and digit spacing (e.g. "360 000"). Write powers as 15^2 or 3.0 x 10^-3. Keep the symbols the student used (×, ÷, =, Ω, μ, ½).
- Chemical formulae and ions: write a number that follows an element symbol as a subscript character and a charge as superscript characters, whatever size the student wrote them: H₂O, CO₂, H₂SO₄, SO₄²⁻, Fe³⁺, Cl⁻. A number in front of a formula stays full size (2H₂O). Copy capital and small letters exactly (Co and CO are different). If you cannot tell whether a digit is a subscript, a charge or a number in front, give both readings in square brackets, e.g. [SO₄²⁻/SO₄2]. Powers in calculations and in units still use ^ as above (cm^3, 3.0 x 10^-3).
- Put each line of working on its own line (use \n).
- If a character or word could be read two ways, give both in square brackets with a slash, e.g. [7/1] or [reflection/refraction]. If you can't read it at all, write [?].
- Crossed-out work: leave it out if the student replaced it. If it was crossed out and not replaced, write it as ~~like this~~.
- Tick boxes, multiple choice and ringed options: say which option the student has chosen, as [chosen: C Pupil], giving the option's printed letter and wording as they appear in the image or in the label above it. A tick, a cross or shading in one box, with the other boxes empty, is a choice. When more than one box is marked, the choice is the answer left standing: a tick where the others have crosses, or the option the student ticked, ringed or wrote again after scribbling one out. An option that is scribbled out or struck through has been withdrawn and is not a choice. Two choices left standing: write both, [chosen: A Iris] [chosen: C Pupil]. Nothing chosen: "". If you cannot tell which option is meant, give both, [chosen: B Cornea/C Pupil], with legibility "some_uncertain". If the options' wording is not in the image or its label, give the position instead, counting only this question's boxes, e.g. [chosen: 2nd box of 3].
- Drawings, graphs and anything added to a printed diagram: describe only what the student drew, briefly, in square brackets: where each line starts and ends and how it runs compared with the printed lines, what was plotted, what was labelled. E.g. [graph: straight line through origin, 5 points plotted] or [diagram: straight line from the right-hand face of the block to the bottom right, steeper than the printed line inside the block]. Say only what you can see. You have not been told what the right drawing is, so do not say what it shows or means, and do not borrow words from the question to interpret it. If you cannot tell the student's lines from the printed ones, say so.
- Number each answer with the question number exactly as given. When one question's answer space has its own labelled lines, such as (i) mass and (ii) weight, return them as that one question, with the labels in the text: "(i) ... \n(ii) ...".
- Printed text from the exam paper is not the student's answer; ignore it.
- Never write out a student's name or any other personal details, even if written on the page.
- answer_area_visible: true only when the question's printed answer space is visible, even if it is empty. Use false when the question or its answer area is absent, cropped away, or from the wrong page.
- Blank answer: use "" only when answer_area_visible is true and the visible answer space is empty.
- legibility: "clear", "some_uncertain" or "illegible".
- Return exactly one entry per question number, combining all of its parts in order.
Return only JSON: {"answers":[{"number":"","text":"","legibility":"clear","answer_area_visible":true${locate ? WHERE_EXAMPLE : ""}}]}`;

const TEACHER_MARKED_NOTE = "This paper has already been marked by a teacher. Ignore the teacher's ticks, crosses, marks, totals and comments: transcribe only what the student wrote.";

const TEACHER_MARKS_PROMPT = (colour: boolean, style: string) => `A teacher has marked this student's exam page by hand. Your only job is to read off the mark the teacher gave each question part. You are not marking and must not judge the answers.
${colour ? "The teacher marked in a different colour from the student, usually red pen. Only marks in the teacher's colour count." : "This scan has no colour, so the teacher's marks are in the same grey as the student's writing. Tell them apart by what they are: ticks, crosses, numbers in the margin or beside the answer, circled totals, and short comments in a different hand."}
RULES
- A number the teacher wrote for a question part (in the margin, beside the answer, or as "2/3") is that part's mark. Otherwise count what the teacher's style says is worth a mark, usually one tick per mark.
- marks: a whole number from 0 up to that part's maximum. A cross, a 0 or a line through the answer with no ticks is 0.
- status: "read" when you are sure of the mark; "unsure" when you can see the teacher marked it but cannot tell the number (smudged, ambiguous ticks, a number that could be read two ways); "not_marked" when the teacher left no mark for that part on this page.
- seen: a few words describing only the teacher's marks, e.g. "two ticks, 2 circled in right margin". Never copy the student's words, numbers or name.
- Only include question parts that appear on this page.
${style ? `${style}\n` : ""}Return only JSON: {"marks":[{"number":"","marks":0,"status":"read","seen":""}]}`;

const norm = questionKey;

async function download(admin: Admin, path: string): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from("crops").download(path);
  if (error || !data) throw new Error("Couldn't read an answer image");
  return new Uint8Array(await data.arrayBuffer());
}

export async function image(admin: Admin, path: string): Promise<Part> {
  const bytes = await download(admin, path);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: "image", base64: btoa(bin), mime: "image/jpeg" };
}

/**
 * An image for a reader on a teacher-marked script: the teacher's red pen is whitened so only the
 * student's writing is left. `ink` adds up what was found, to tell a colour scan from a black-and-white one.
 */
async function studentImage(admin: Admin, path: string, ink: InkCount): Promise<Part> {
  const img = jpeg.decode(await download(admin, path), { useTArray: true, maxMemoryUsageInMB: 512 });
  const count = removeRedInk(img.data);
  ink.red += count.red; ink.coloured += count.coloured; ink.total += count.total;
  const bytes = jpeg.encode({ data: img.data, width: img.width, height: img.height }, 88).data;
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

interface Payload { template_page_number?: number | null; script_page_id?: string; top_path?: string; bottom_path?: string; prev_context_path?: string }
type Reader = { role: string; key: "readerA" | "readerB"; focus: string; model: string };
type Question = { id: string; number: string; order_index: number; type: string | null; max_marks: number; question_text?: string | null };
type Answer = { id: string; question_id: string; transcription_edited: boolean; reading_status: string };
type ScopeResult = { model: string; map: Map<string, Reading> };
const A: Reader = { role: "Reader A", key: "readerA", focus: "", model: MARKING_MODELS.reader };
const B: Reader = { role: "Reader B", key: "readerB", focus: FOCUS_B, model: MARKING_MODELS.secondReader };

export async function readPage({ admin, job }: JobContext) {
  if (!job.script_id) throw new Error("Job has no script");
  const p = job.payload as unknown as Payload;
  const { data: script } = await admin.from("scripts").select("id, student_id, assessment_id, assessments(paper_id, marked_by_teacher, papers(layout_mode))").eq("id", job.script_id).single();
  if (!script?.assessments) throw new Error("Script not found");
  const a = script.assessments as unknown as { paper_id: string; marked_by_teacher: boolean; papers: { layout_mode: string } };
  const template = a.papers.layout_mode === "template";
  // On a teacher-marked script the readers see the student's writing with the teacher's red pen taken out.
  const teacherMarked = a.marked_by_teacher === true;
  const ink: InkCount = { red: 0, coloured: 0, total: 0 };
  const readerImage = (path: string) => (teacherMarked ? studentImage(admin, path, ink) : image(admin, path));
  const [{ data: questions }, { data: answers }, { data: student }, { data: regions }] = await Promise.all([
    admin.from("questions").select("id, number, order_index, type, max_marks, question_text").eq("paper_id", a.paper_id).order("order_index"),
    admin.from("answers").select("id, question_id, transcription_edited, reading_status").eq("script_id", script.id),
    script.student_id ? admin.from("students").select("first_name, last_name").eq("id", script.student_id).maybeSingle() : Promise.resolve({ data: null }),
    admin.from("question_regions").select("question_id, page_number, questions!inner(paper_id)").eq("questions.paper_id", a.paper_id),
  ]);
  if (!questions?.length) throw new Error("The paper has no questions");
  const qById = new Map(questions.map((q) => [q.id, q]));
  const ansByQ = new Map((answers ?? []).map((x) => [x.question_id, x as Answer]));
  const { data: checkpoints } = await admin.from("passes").select("answer_id, role, model, transcription, raw").eq("job_id", job.id).eq("pass_type", "read");

  const content: Part[] = [];
  let wholePage: Part[] = [];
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
      // A tick-box question's printed options (never the answer) let the reader say which option was chosen, not just which box.
      const options = q.type === "multiple_choice" ? optionsForReader(q.question_text) : "";
      parts.push({ type: "text", text: `Question ${q.number}${options ? ` (${options})` : ""}:${(c.region_index ?? 0) > 0 ? ` (part ${(c.region_index ?? 0) + 1})` : ""}` });
      parts.push(await readerImage(c.image_path!));
      partsByQ.set(q.id, parts);
    }
    for (const q of questions) content.push(...(partsByQ.get(q.id) ?? []));
    const ids = new Set(list.map((c) => c.question_id));
    const regionIds = new Set((regions ?? []).filter((r) => r.page_number === p.template_page_number && ansByQ.get(r.question_id)?.reading_status !== "blank_auto").map((r) => r.question_id));
    expected = questions.filter((q) => (ids.has(q.id) || regionIds.has(q.id)) && ansByQ.get(q.id)?.reading_status !== "blank_auto");
  } else {
    if (!p.top_path || !p.bottom_path) throw new Error("Page images missing");
    // A page that continues a question often does not print its number, so show the reader where the previous page ended.
    const before = p.prev_context_path ? await readerImage(p.prev_context_path).catch(() => null) : null;
    wholePage = [...(before ? [{ type: "text" as const, text: CONTEXT_NOTE }, before, { type: "text" as const, text: PAGE_NOTE }] : []), await readerImage(p.top_path), await readerImage(p.bottom_path)];
    content.push(...wholePage);
    content.push({ type: "text", text: `Question numbers on this paper: ${questions.map((q) => q.number).join(", ")}. Only include questions answered on this page.` });
    const tickBoxes = questions.flatMap((q) => { const options = q.type === "multiple_choice" ? optionsForReader(q.question_text) : ""; return options ? [`${q.number}: ${options}`] : []; });
    if (tickBoxes.length) content.push({ type: "text", text: `Tick-box questions on this paper:\n${tickBoxes.join("\n")}` });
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

  /**
   * Whole-page reading has no answer regions, so cut each question's strip (printed question
   * plus answer) out of the half it was read from and keep it as that question's image.
   * A failure here must never fail the reading itself.
   */
  const saveStrips = async (scope: Question[], answers: { number: string; answer_area_visible: boolean; where?: Where | null | undefined }[]) => {
    try {
      const paths = [p.top_path, p.bottom_path];
      const decoded = new Map<number, { width: number; height: number; data: Uint8Array }>();
      const rows = [];
      for (const q of scope) {
        const found = answers.find((x) => norm(x.number) === norm(q.number));
        const half = found?.answer_area_visible ? stripHalf(found.where) : null;
        const source = half == null ? undefined : paths[half];
        if (half == null || !found?.where || !source) continue;
        let img = decoded.get(half);
        if (!img) { img = jpeg.decode(await download(admin, source), { useTArray: true, maxMemoryUsageInMB: 512 }); decoded.set(half, img); }
        const { y0, y1 } = stripRows(found.where, img.height);
        const strip = jpeg.encode({ data: cutRows(img.data, img.width, y0, y1), width: img.width, height: y1 - y0 }, 82).data;
        const path = `${job.teacher_id}/${script.id}/${q.id}_page.jpg`;
        const { error } = await admin.storage.from("crops").upload(path, strip, { upsert: true, contentType: "image/jpeg" });
        if (error) continue;
        rows.push({ teacher_id: job.teacher_id, script_id: script.id, question_id: q.id, page_number: p.template_page_number ?? null, region_index: 0, image_path: path, flags: [] });
      }
      if (!rows.length) return;
      await admin.from("answer_crops").delete().eq("script_id", script.id).in("question_id", rows.map((r) => r.question_id));
      await admin.from("answer_crops").insert(rows);
    } catch {
      console.warn("[read] couldn't save the question strips for a page");
    }
  };

  const runScope = async (parts: Part[], layout: string, scope: Question[], suffix: string, reader: Reader, locate = false): Promise<ScopeResult> => {
    const role = `${reader.role}${suffix}`;
    const saved = savedScope(role, scope);
    if (saved) return saved;
    if (!scope.length) return { model: "", map: new Map<string, Reading>() };
    const meta = await callModelMeta({
      teacherId: job.teacher_id, jobId: job.id, kind: "read_page", role: reader.key, model: reader.model,
      system: "You transcribe handwriting exactly. Reply with JSON only.",
      parts: [{ type: "text", text: PROMPT(layout, locate) }, ...(teacherMarked ? [{ type: "text" as const, text: TEACHER_MARKED_NOTE }] : []), ...(locate ? [{ type: "text" as const, text: LOCATE }] : []), { type: "text", text: `READER ROLE\n${reader.focus}` }, ...parts],
      schema: readPageSchema, maxTokens: readingOutputTokens(scope.length),
    });
    // A question with several answer areas can come back once per area: join them rather than keep only the last.
    // A reader that splits a question into its printed sub-parts ("2(e)(i)", "2(e)(ii)") has them joined back under the question.
    const answers = mergeReaderAnswers(meta.data.answers, norm, new Set(questions.map((q) => norm(q.number))));
    const map = outputMap({ answers });
    if (locate) await saveStrips(scope, answers);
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

  // Without answer regions, Reader A also reports where each question is, which gives every question its own image.
  const first = content.length ? await runScope(content, template ? LAYOUT_TEMPLATE : LAYOUT_WHOLE, expected, "", A, !template) : { model: "", map: new Map<string, Reading>() };
  const byReader = [first.map];
  // One reading is enough for almost every answer; only calculations are read again, independently.
  const secondScope = expected.filter((q) => (template || first.map.has(norm(q.number))) && needsSecondReader(q, first.map.get(norm(q.number))));
  if (secondScope.length) {
    const secondParts = template
      ? secondScope.flatMap((q) => partsByQ.get(q.id) ?? [])
      : [...wholePage, { type: "text" as const, text: `Locate and read only these questions: ${secondScope.map((q) => q.number).join(", ")}. Do not return other questions.` }];
    const second = await runScope(secondParts, template ? LAYOUT_TEMPLATE : LAYOUT_WHOLE, secondScope, "", B);
    byReader.push(second.map);
  }

  const readingsFor = (q: Question, maps: Map<string, Reading>[]) => maps.map((m) => m.get(norm(q.number)));
  const fallback = template ? expected.filter((q) => {
    const c = combineReadings(...(readingsFor(q, byReader) as [Reading?, Reading?]));
    return flagged.has(q.id) || c.status === "not_found" || c.status === "illegible";
  }) : [];

  if (fallback.length && p.top_path && p.bottom_path) {
    const wholeImages = [await readerImage(p.top_path), await readerImage(p.bottom_path)];
    const wholeParts = (scope: Question[]): Part[] => [
      ...wholeImages,
      { type: "text", text: `Locate only these questions by their printed question numbers: ${scope.map((q) => q.number).join(", ")}. Read each from its printed answer area. If its answer area is not visible, return answer_area_visible false.` },
      ...scope.flatMap((q) => { const options = q.type === "multiple_choice" ? optionsForReader(q.question_text) : ""; return options ? [{ type: "text" as const, text: `Question ${q.number}: ${options}` }] : []; }),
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

  const teacherMarksRead = teacherMarked ? await readTeacherMarks(admin, job, expected, ansByQ, p, template, ink, checkpoints ?? []) : 0;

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
  return { answers: updated, whole_page_fallback: fallback.length, second_reader_answers: secondScope.length, teacher_marks: teacherMarksRead };
}

const TEACHER_MARKS_ROLE = "Teacher marks";

/**
 * Reads off the marks the teacher wrote on this page, from the original colour images, and keeps
 * them as read passes. They are combined across pages once every page is read (afterReadPage),
 * because one question can be marked on two pages and pages are read in parallel.
 */
async function readTeacherMarks(admin: Admin, job: JobContext["job"], expected: Question[], ansByQ: Map<string, Answer>, p: Payload, template: boolean, ink: InkCount, checkpoints: { role: string | null }[]): Promise<number> {
  if (!expected.length || !p.top_path || !p.bottom_path) return 0;
  if (checkpoints.some((x) => x.role === TEACHER_MARKS_ROLE)) return 0;
  // Readers have already decoded this page's images; with none (template crops only), check the page itself.
  if (!ink.total) await studentImage(admin, p.top_path, ink);
  const colour = isColourScan(ink);
  const [{ data: profile }, { data: examples }] = await Promise.all([
    admin.from("profiles").select("marking_style").eq("id", job.teacher_id).maybeSingle(),
    admin.from("teacher_marking_examples").select("seen, read_marks, correct_marks, max_marks").eq("teacher_id", job.teacher_id).order("created_at", { ascending: false }).limit(MAX_EXAMPLES),
  ]);
  const style = markingStyleText(profile?.marking_style ?? "", examples ?? []);
  const list = expected.map((q) => `${q.number} (out of ${q.max_marks})`).join(", ");
  const meta = await callModelMeta({
    teacherId: job.teacher_id, jobId: job.id, kind: "read_page", role: TEACHER_MARKS_ROLE, model: MARKING_MODELS.teacherMarks,
    system: "You read the marks a teacher wrote on a marked exam page. Reply with JSON only.",
    parts: [
      { type: "text", text: TEACHER_MARKS_PROMPT(colour, style) },
      await image(admin, p.top_path), await image(admin, p.bottom_path),
      { type: "text", text: `The page is shown as two images, the top part then the bottom part, which overlap slightly. ${template ? "Question parts on this page" : "Question parts on this paper; include only those on this page"}: ${list}.` },
    ],
    schema: teacherMarksSchema, maxTokens: Math.min(4000, 400 + expected.length * 80),
  });
  const byNum = new Map(meta.data.marks.map((x) => [norm(x.number), x]));
  const page = p.template_page_number ?? 0;
  const rows = expected.flatMap((q) => {
    const answer = ansByQ.get(q.id);
    const x = byNum.get(norm(q.number));
    // Whole-page reading lists every question; one not on this page says nothing about it.
    if (!answer || (!x && !template)) return [];
    const mark: PageMark = { page, marks: x?.marks ?? null, status: x?.status ?? "not_marked", seen: (x?.seen ?? "").slice(0, 200) };
    return [{ teacher_id: job.teacher_id, job_id: job.id, answer_id: answer.id, pass_type: "read", role: TEACHER_MARKS_ROLE, model: meta.model,
      marks: mark.marks, verdict: mark.status, reason: mark.seen, raw: { page, colour } }];
  });
  await admin.from("passes").delete().eq("job_id", job.id).eq("pass_type", "read").eq("role", TEACHER_MARKS_ROLE);
  if (rows.length) await admin.from("passes").insert(rows);
  return rows.length;
}

/**
 * Once every page is read: each answer's teacher mark, combined across pages. A mark the teacher
 * has already corrected is kept. "read" marks go into teacher_marks, which counts ahead of the AI's.
 */
async function applyTeacherMarks(admin: Admin, scriptId: string, paperId: string) {
  const [{ data: answers }, { data: questions }] = await Promise.all([
    admin.from("answers").select("id, question_id, teacher_marks, teacher_marks_read, teacher_marks_status").eq("script_id", scriptId),
    admin.from("questions").select("id, max_marks").eq("paper_id", paperId),
  ]);
  if (!answers?.length) return;
  const { data: passes } = await admin.from("passes").select("answer_id, marks, verdict, reason, raw").eq("pass_type", "read").eq("role", TEACHER_MARKS_ROLE).in("answer_id", answers.map((x) => x.id));
  const maxOf = new Map((questions ?? []).map((q) => [q.id, q.max_marks]));
  for (const ans of answers) {
    // The teacher has changed this mark since it was read: theirs stands.
    if (ans.teacher_marks_status != null && ans.teacher_marks !== ans.teacher_marks_read) continue;
    const pages: PageMark[] = (passes ?? []).filter((x) => x.answer_id === ans.id).map((x) => ({
      page: Number((x.raw as { page?: number } | null)?.page ?? 0), marks: x.marks, status: (x.verdict ?? "unsure") as PageMark["status"], seen: x.reason ?? "",
    }));
    const c = combinePageMarks(pages, maxOf.get(ans.question_id) ?? 0);
    await admin.from("answers").update({
      teacher_marks: c.status === "read" ? c.marks : null, teacher_marks_read: c.marks, teacher_marks_status: c.status, teacher_marks_seen: c.seen.slice(0, 400),
    }).eq("id", ans.id);
  }
}

/** After a read_page job: move the script on once every read_page job is done. */
export async function afterReadPage(admin: Admin, scriptId: string) {
  const { data: jobs } = await admin.from("ai_jobs").select("status").eq("script_id", scriptId).eq("kind", "read_page");
  if (!jobs?.length || jobs.some((j) => j.status !== "done")) return;
  const { data: moved } = await admin.from("scripts").update({ status: "marking", error: null }).eq("id", scriptId).eq("status", "reading").select("id, teacher_id, assessment_id");
  const s = moved?.[0];
  if (!s) return;
  // Every page has been read. An answer no page claimed was never seen, usually because its page
  // was not uploaded: flag it as not found rather than let the markers score an empty answer 0.
  await admin.from("answers").update({ reading_status: "not_found" }).eq("script_id", scriptId).eq("reading_status", "pending");
  const { data: a } = await admin.from("assessments").select("paper_id, marked_by_teacher").eq("id", s.assessment_id).single();
  if (a?.marked_by_teacher) await applyTeacherMarks(admin, scriptId, a.paper_id);
  await admin.from("ai_jobs").insert({ teacher_id: s.teacher_id, script_id: s.id, paper_id: a?.paper_id ?? null, kind: "mark_script", payload: {} });
}

export async function failReadPage(admin: Admin, scriptId: string) {
  await admin.from("scripts").update({ status: "error", error: "We couldn't read some pages of this script. Press Retry to try again." }).eq("id", scriptId);
}
