import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { SAME_WORDING, wordingSimilarity, type MatchKind } from "./answer-similarity";

/** How many differently worded answers are sent for the meaning check at once. */
const MAX_MEANING_CHECK = 60;

export interface SimilarAnswer {
  answerId: string;
  scriptId: string;
  assessmentId: string;
  studentId: string | null;
  /** The class and assessment, for answers outside the one being reviewed. */
  where: string;
  sameAssessment: boolean;
  transcription: string;
  /** The mark it has now: a teacher's own, else the AI's. */
  currentMarks: number | null;
  match: MatchKind;
}

/**
 * Other students' answers to the same question that say what this one says, so the teacher's mark
 * for it can be given to them too. Looks in this class (all marked or reviewed scripts) and in the
 * teacher's other classes on the same paper (scripts not yet reviewed), skipping answers the teacher
 * has already marked and answers on hand-marked scripts. Wording is compared for free; the rest go to a cheap meaning check that sees
 * answers only, never names. Everything is read through the caller's own session.
 */
export const findSimilarAnswers = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { answerId: string; marks: number }) => z.object({ answerId: z.string().uuid(), marks: z.number().int().min(0).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: ref } = await db.from("answers").select("id, question_id, transcription, scripts!inner(assessment_id)").eq("id", data.answerId).maybeSingle();
    if (!ref) throw new Error("Answer not found");
    const refAssessment = (ref.scripts as unknown as { assessment_id: string }).assessment_id;
    const { data: q } = await db.from("questions").select("number, max_marks, question_text, mark_scheme").eq("id", ref.question_id).maybeSingle();
    if (!q || !ref.transcription.trim()) return { matches: [] as SimilarAnswer[] };
    const { data: rows, error } = await db.from("answers")
      .select("id, script_id, transcription, marks, teacher_marks, reading_status, scripts!inner(id, status, student_id, assessment_id, assessments(title, classes(name)))")
      .eq("question_id", ref.question_id).neq("id", ref.id).is("teacher_marks", null)
      // Answers on hand-marked scripts take the mark the teacher wrote on that page, not another student's.
      .is("teacher_marks_status", null).limit(2000);
    if (error) throw new Error("Couldn't look for similar answers");
    type Row = { id: string; script_id: string; transcription: string; marks: number | null; reading_status: string; scripts: { status: string | null; student_id: string | null; assessment_id: string; assessments: { title: string | null; classes: { name: string } | null } | null } };
    const candidates = ((rows ?? []) as unknown as Row[]).filter((r) => {
      if (!r.transcription.trim() || r.reading_status === "not_found") return false;
      const same = r.scripts.assessment_id === refAssessment;
      return same ? ["marked", "reviewed"].includes(r.scripts.status ?? "") : r.scripts.status === "marked";
    });
    const toMatch = (r: Row, match: MatchKind): SimilarAnswer => ({
      answerId: r.id, scriptId: r.script_id, assessmentId: r.scripts.assessment_id, studentId: r.scripts.student_id,
      where: [r.scripts.assessments?.classes?.name, r.scripts.assessments?.title].filter(Boolean).join(", "),
      sameAssessment: r.scripts.assessment_id === refAssessment, transcription: r.transcription, currentMarks: r.marks, match,
    });
    const wording = candidates.filter((r) => wordingSimilarity(ref.transcription, r.transcription) >= SAME_WORDING);
    const rest = candidates.filter((r) => !wording.includes(r))
      // This class first, so the check covers the answers the teacher is looking at.
      .sort((a, b) => Number(b.scripts.assessment_id === refAssessment) - Number(a.scripts.assessment_id === refAssessment))
      .slice(0, MAX_MEANING_CHECK);
    let meaning: Row[] = [];
    if (rest.length) {
      const { sameMeaning } = await import("./similar-answers.server");
      const picked = await sameMeaning(context.userId, q, ref.transcription, data.marks, rest.map((r) => r.transcription)).catch(() => [] as number[]);
      meaning = picked.map((i) => rest[i]!);
    }
    return { matches: [...wording.map((r) => toMatch(r, "same_wording")), ...meaning.map((r) => toMatch(r, "same_meaning"))] };
  });

/**
 * Gives the teacher's mark to the answers they ticked, updates each affected script's totals, and,
 * if asked, saves the decision to the question's mark scheme guidance so later marking agrees.
 */
export const applyMarkToAnswers = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { referenceAnswerId: string; answerIds: string[]; marks: number; saveGuidance: boolean }) =>
    z.object({ referenceAnswerId: z.string().uuid(), answerIds: z.array(z.string().uuid()).max(500), marks: z.number().int().min(0).max(100), saveGuidance: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: ref } = await db.from("answers").select("question_id, transcription, teacher_id").eq("id", data.referenceAnswerId).maybeSingle();
    if (!ref) throw new Error("Answer not found");
    const { data: q } = await db.from("questions").select("max_marks").eq("id", ref.question_id).maybeSingle();
    if (!q) throw new Error("Question not found");
    const marks = Math.min(q.max_marks, data.marks);
    let updated: { script_id: string }[] = [];
    if (data.answerIds.length) {
      // Only answers to the same question can take this mark.
      const { data: rows, error } = await db.from("answers").update({ teacher_marks: marks }).in("id", data.answerIds).eq("question_id", ref.question_id).select("script_id");
      if (error) throw new Error("Couldn't apply the mark");
      updated = rows ?? [];
    }
    const { scriptTotals } = await import("./resolveMarks");
    const scriptIds = [...new Set(updated.map((r) => r.script_id))];
    if (scriptIds.length) {
      const { data: scripts } = await db.from("scripts").select("id, assessments(classes(rigour))").in("id", scriptIds);
      for (const s of scripts ?? []) {
        const rigour = (s.assessments as unknown as { classes: { rigour: string } | null } | null)?.classes?.rigour ?? "standard";
        const { data: ans } = await db.from("answers").select("marks, exam_marks, teacher_marks, teacher_marks_status, needs_review").eq("script_id", s.id);
        await db.from("scripts").update(scriptTotals(ans ?? [], rigour)).eq("id", s.id);
      }
    }
    let guidanceSaved = false;
    if (data.saveGuidance) {
      const { guidanceEntry } = await import("./answer-similarity");
      const entry = guidanceEntry(ref.transcription, marks, q.max_marks);
      if (entry) {
        const { data: g } = await db.from("scheme_guidance").select("accept, reject").eq("question_id", ref.question_id).maybeSingle();
        const list = (entry.list === "accept" ? g?.accept : g?.reject) ?? [];
        if (!list.includes(entry.text)) {
          const { error } = await db.from("scheme_guidance").upsert({ question_id: ref.question_id, teacher_id: ref.teacher_id, ...(entry.list === "accept" ? { accept: [...list, entry.text] } : { reject: [...list, entry.text] }), approved: true, approved_at: new Date().toISOString() }, { onConflict: "question_id" });
          guidanceSaved = !error;
        } else guidanceSaved = true;
      }
    }
    return { updated: updated.length, scripts: scriptIds.length, guidanceSaved };
  });

/**
 * "I'm happy": accepts the flagged answers the teacher was shown, keeping the AI's mark and reading exactly as they
 * are. The AI's mark is recorded as the teacher's, which clears each flag, and each script's totals and flag count are
 * worked out again, so the assessment moves on to Give feedback. An answer the AI gave no mark is left flagged.
 * With `undo`, the same answers lose that recorded mark again and are flagged as before (the toast's Undo).
 */
export const acceptFlaggedAnswers = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; answerIds: string[]; undo?: boolean }) =>
    z.object({ assessmentId: z.string().uuid(), answerIds: z.array(z.string().uuid()).max(5000), undo: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const touched = new Set<string>();
    let accepted = 0;
    let skipped = 0;
    const acceptedIds: string[] = [];
    const { acceptPlan } = await import("./accept-flagged");
    for (let i = 0; i < data.answerIds.length; i += 200) {
      const ids = data.answerIds.slice(i, i + 200);
      // Only this assessment's flagged answers: on accept, those the teacher has not settled; on undo, those accepted.
      let q = db.from("answers").select("id, marks, script_id, scripts!inner(assessment_id)")
        .in("id", ids).eq("scripts.assessment_id", data.assessmentId).eq("needs_review", true);
      q = data.undo ? q.not("teacher_marks", "is", null).is("teacher_marks_status", null) : q.is("teacher_marks", null);
      const { data: rows, error } = await q;
      if (error) throw new Error("Couldn't read the flagged answers");
      if (data.undo) {
        if (!rows?.length) continue;
        const { data: done, error: e } = await db.from("answers").update({ teacher_marks: null }).in("id", rows.map((r) => r.id)).select("id, script_id");
        if (e) throw new Error("Couldn't undo");
        for (const r of done ?? []) { touched.add(r.script_id); acceptedIds.push(r.id); }
        accepted += done?.length ?? 0;
        continue;
      }
      const plan = acceptPlan(rows ?? []);
      skipped += plan.skipped.length;
      for (const [marks, markIds] of plan.byMark) {
        const { data: done, error: e } = await db.from("answers").update({ teacher_marks: marks }).in("id", markIds).is("teacher_marks", null).select("id, script_id");
        if (e) throw new Error("Couldn't accept the answers");
        for (const r of done ?? []) { touched.add(r.script_id); acceptedIds.push(r.id); }
        accepted += done?.length ?? 0;
      }
    }
    const { scriptTotals } = await import("./resolveMarks");
    const scriptIds = [...touched];
    if (scriptIds.length) {
      const { data: scripts } = await db.from("scripts").select("id, assessments(classes(rigour))").in("id", scriptIds);
      for (const s of scripts ?? []) {
        const rigour = (s.assessments as unknown as { classes: { rigour: string } | null } | null)?.classes?.rigour ?? "standard";
        const { data: ans } = await db.from("answers").select("marks, exam_marks, teacher_marks, teacher_marks_status, needs_review").eq("script_id", s.id);
        await db.from("scripts").update(scriptTotals(ans ?? [], rigour)).eq("id", s.id);
      }
    }
    return { accepted, acceptedIds, skipped, scripts: scriptIds.length };
  });
