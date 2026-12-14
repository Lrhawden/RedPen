/**
 * Server side of typed answers (typed-answers.ts): what the student's page shows, saving as they type,
 * and handing in. Every call is keyed by the link token and runs with the service client, because a
 * student never signs in. Nothing here loads a student's name, and the mark scheme never leaves the server.
 */
import { mergeQuestionRegions } from "./regions";
import { PDF_DRAWN_NOTE, cleanAnswers, typedAnswerRows, typedBlankPass, typedOptions, TOKEN_PATTERN } from "./typed-answers";
import { printedQuestionText } from "./marked-papers-layout";
import type { Admin } from "./jobs/types";
import { DRAWINGS_KEY, MAX_IMAGES, cleanDrawings, drawnTranscription, jpegBytes, type Drawings } from "./typed-drawing";

/** A drawn answer's picture, made in the browser at hand-in: the page with the drawing on it, cut to the answer area. */
export interface DrawnImage { page: number; data: string }

export interface TypedQuestion {
  id: string; number: string; max_marks: number; type: string | null;
  /** The printed question, without its Options line: shown only where the question has no box on a page. */
  text: string;
  options: { label: string; text: string }[];
  regions: { page_number: number; x: number; y: number; w: number; h: number }[];
}
export interface TypedTest {
  title: string;
  handedIn: boolean;
  pages: { page_number: number; url: string | null; width: number | null; height: number | null }[];
  questions: TypedQuestion[];
  draft: Record<string, string>;
  drawings: Drawings;
}

export const NOT_FOUND = "This link doesn't work any more. Ask your teacher for a new one.";

async function linkFor(admin: Admin, token: string) {
  if (!TOKEN_PATTERN.test(token)) throw new Error(NOT_FOUND);
  const { data: link } = await admin.from("typed_links")
    .select("id, teacher_id, assessment_id, student_id, draft, submitted_at, opened_at, assessments(id, title, status, paper_id, papers(title))")
    .eq("token", token).maybeSingle();
  if (!link) throw new Error(NOT_FOUND);
  const a = link.assessments as unknown as { id: string; title: string | null; status: string; paper_id: string; papers: { title: string } | null } | null;
  if (!a || a.status === "archived") throw new Error(NOT_FOUND);
  return { link, assessment: a };
}

async function questionsOf(admin: Admin, paperId: string) {
  const { data } = await admin.from("questions").select("id, number, max_marks, type, question_text, order_index").eq("paper_id", paperId).order("order_index");
  return data ?? [];
}

/** Everything the student's page needs: the paper's pages with their answer boxes, and what they typed so far. */
export async function loadTyped(admin: Admin, token: string): Promise<TypedTest> {
  const { link, assessment } = await linkFor(admin, token);
  const questions = await questionsOf(admin, assessment.paper_id);
  const ids = questions.map((q) => q.id);
  const [{ data: pageRows }, { data: regionRows }] = await Promise.all([
    admin.from("paper_pages").select("page_number, image_path, width, height").eq("paper_id", assessment.paper_id).order("page_number"),
    ids.length ? admin.from("question_regions").select("question_id, page_number, x, y, w, h").in("question_id", ids) : Promise.resolve({ data: [] as { question_id: string; page_number: number; x: number; y: number; w: number; h: number }[] }),
  ]);
  const regions = mergeQuestionRegions(regionRows ?? []);
  // Only pages with an answer box are shown: covers, formula sheets and blank pages have nothing to type into.
  const boxed = new Set(regions.map((r) => r.page_number));
  const shown = (pageRows ?? []).filter((p) => boxed.has(p.page_number) && p.image_path);
  const paths = shown.map((p) => p.image_path!);
  const { data: signed } = paths.length ? await admin.storage.from("papers").createSignedUrls(paths, 6 * 3600) : { data: [] };
  const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const usable = new Set(shown.map((p) => p.page_number));
  if (!link.opened_at && !link.submitted_at) await admin.from("typed_links").update({ opened_at: new Date().toISOString() }).eq("id", link.id);
  return {
    title: assessment.title || assessment.papers?.title || "Test",
    handedIn: !!link.submitted_at,
    pages: shown.map((p) => ({ page_number: p.page_number, url: urls.get(p.image_path!) ?? null, width: p.width, height: p.height })),
    questions: questions.map((q) => ({
      id: q.id, number: q.number, max_marks: q.max_marks, type: q.type,
      text: printedQuestionText(q.question_text ?? ""),
      options: typedOptions(q),
      regions: regions.filter((r) => r.question_id === q.id && usable.has(r.page_number)).map(({ page_number, x, y, w, h }) => ({ page_number, x, y, w, h })),
    })),
    draft: cleanAnswers((link.draft ?? {}) as Record<string, unknown>, ids),
    drawings: cleanDrawings(((link.draft ?? {}) as Record<string, unknown>)[DRAWINGS_KEY], ids),
  };
}

/** Saves what the student has typed so far. Refused once the paper is handed in. */
export async function saveTypedDraft(admin: Admin, token: string, answers: Record<string, string>, drawings: unknown = {}) {
  const { link, assessment } = await linkFor(admin, token);
  if (link.submitted_at) throw new Error("You've already handed this in.");
  const questions = await questionsOf(admin, assessment.paper_id);
  const ids = questions.map((q) => q.id);
  const draft = { ...cleanAnswers(answers, ids), [DRAWINGS_KEY]: cleanDrawings(drawings, ids) };
  const { error } = await admin.from("typed_links").update({ draft, updated_at: new Date().toISOString() }).eq("id", link.id).is("submitted_at", null);
  if (error) throw new Error("Couldn't save your answers. Check your internet connection.");
  return { savedAt: new Date().toISOString() };
}

export const SCANNED_ALREADY = "Your teacher already has a paper from you for this test. Ask them if you need to hand in typed answers instead.";

/**
 * Hands in a typed paper: a script with source "typed", one answer row per question as typed, and a
 * mark_script job, so it is marked and gets feedback like a scanned script, with no reading step.
 * `via` "pdf" is the teacher uploading a returned fillable PDF; that may replace an earlier typed
 * hand-in. A scanned script for the same student is never replaced.
 */
export async function submitTyped(admin: Admin, token: string, answers: Record<string, string>, via: "link" | "pdf", drawings: unknown = {}, images: Record<string, DrawnImage[]> = {}) {
  const { link, assessment } = await linkFor(admin, token);
  if (link.submitted_at && via === "link") throw new Error("You've already handed this in.");
  const questions = await questionsOf(admin, assessment.paper_id);
  if (!questions.length) throw new Error("This test isn't ready yet. Ask your teacher.");
  const ids = questions.map((q) => q.id);
  const typedText = cleanAnswers(answers, ids);
  const drawn = cleanDrawings(drawings, ids);
  // A drawn answer's reading says what was drawn, then anything typed with it; the markers mark its picture.
  const clean: Record<string, string> = { ...typedText };
  for (const [id, items] of Object.entries(drawn)) clean[id] = drawnTranscription(items, typedText[id] ?? "");
  // A returned PDF with pen marks on a graph or diagram: its picture comes with it, made at upload.
  const penDrawn = via === "pdf" ? Object.keys(images).filter((id) => ids.includes(id) && !drawn[id] && (images[id]?.length ?? 0) > 0) : [];
  for (const id of penDrawn) clean[id] = [PDF_DRAWN_NOTE, typedText[id] ?? ""].filter(Boolean).join("\n");

  const { data: existing } = await admin.from("scripts").select("id, source").eq("assessment_id", assessment.id).eq("student_id", link.student_id).maybeSingle();
  if (existing && existing.source !== "typed") throw new Error(SCANNED_ALREADY);
  const now = new Date().toISOString();
  const fresh = { status: "marking", error: null, source: "typed", run_started_at: now, total_marks: null, exam_total: null, needs_review_count: 0, reviewed_at: null };
  let scriptId = existing?.id;
  if (scriptId) {
    // A typed paper handed in again (a corrected PDF): start its marking afresh.
    await admin.from("ai_jobs").delete().eq("script_id", scriptId).in("status", ["queued", "failed"]);
    await admin.from("script_feedback").delete().eq("script_id", scriptId);
    await admin.from("answers").delete().eq("script_id", scriptId);
    await admin.from("answer_crops").delete().eq("script_id", scriptId);
    await admin.from("scripts").update(fresh).eq("id", scriptId);
  } else {
    const { data: s, error } = await admin.from("scripts").insert({ teacher_id: link.teacher_id, assessment_id: assessment.id, student_id: link.student_id, ...fresh }).select("id").single();
    if (error || !s) throw new Error("Couldn't hand in your answers. Please try again.");
    scriptId = s.id;
  }
  const { data: rows, error: ansErr } = await admin.from("answers").insert(typedAnswerRows(link.teacher_id, scriptId, ids, clean)).select("id, reading_status");
  if (ansErr) throw new Error("Couldn't hand in your answers. Please try again.");
  const blanks = (rows ?? []).filter((r) => r.reading_status === "blank_auto").map((r) => typedBlankPass(link.teacher_id, r.id));
  if (blanks.length) await admin.from("passes").insert(blanks);
  await saveDrawnImages(admin, link.teacher_id, scriptId, [...Object.keys(drawn), ...penDrawn], images);
  await admin.from("typed_links").update({ draft: { ...typedText, [DRAWINGS_KEY]: drawn }, submitted_at: now, submitted_via: via, script_id: scriptId, updated_at: now }).eq("id", link.id);
  await admin.from("ai_jobs").insert({ teacher_id: link.teacher_id, script_id: scriptId, paper_id: assessment.paper_id, kind: "mark_script", payload: {} });
  await queueBreakdown(admin, link.teacher_id, assessment.id);
  try {
    const { chainWorker } = await import("./jobs/worker-config.server");
    await chainWorker(admin, 0);
  } catch {
    // The one-minute backstop picks the job up.
  }
  return { scriptId, answered: Object.keys(clean).length, questions: ids.length };
}

/**
 * Stores each drawn answer's picture as its answer image, as split confirmation stores a scanned
 * answer's crop, so markers, the review page and the marked papers show it. A picture that is not a
 * sound JPEG is left out; the answer is then marked from the reading of what was drawn.
 */
async function saveDrawnImages(admin: Admin, teacherId: string, scriptId: string, drawnIds: string[], images: Record<string, DrawnImage[]>) {
  const rows: { teacher_id: string; script_id: string; question_id: string; page_number: number; region_index: number; image_path: string; flags: string[] }[] = [];
  for (const id of drawnIds) {
    for (const [i, img] of (images[id] ?? []).entries()) {
      if (rows.length >= MAX_IMAGES) break;
      const bytes = jpegBytes(img.data);
      if (!bytes || !Number.isInteger(img.page)) continue;
      const path = `${teacherId}/${scriptId}/${id}_${i}.jpg`;
      const { error } = await admin.storage.from("crops").upload(path, bytes, { upsert: true, contentType: "image/jpeg" });
      if (!error) rows.push({ teacher_id: teacherId, script_id: scriptId, question_id: id, page_number: img.page, region_index: i, image_path: path, flags: [] });
    }
  }
  if (rows.length) await admin.from("answer_crops").insert(rows);
}

/** As enqueueReadJobs does: the paper's breakdowns, when this assessment's feedback uses them. */
async function queueBreakdown(admin: Admin, teacherId: string, assessmentId: string) {
  const { data: a } = await admin.from("assessments").select("paper_id, feedback_parts").eq("id", assessmentId).maybeSingle();
  if (!a) return;
  const { BREAKDOWN_PARTS, feedbackParts } = await import("./feedback-tailoring");
  if (!feedbackParts(a.feedback_parts).some((p) => BREAKDOWN_PARTS.includes(p))) return;
  const { queueBreakdownIfNeeded } = await import("./jobs/write-breakdown.server");
  await queueBreakdownIfNeeded(admin, teacherId, a.paper_id);
}
