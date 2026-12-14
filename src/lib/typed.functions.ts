import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";
import { MAX_TYPED_CHARS, newToken } from "./typed-answers";

/*
 * Typed answers (typed-answers.ts, typed.server.ts). The first three functions are public: a student
 * opens their link without signing in, so the token is the only key and every check is on the server.
 * The rest are the teacher's, behind the usual admin middleware, with ownership checked through the
 * teacher's own RLS session before the service client writes.
 */

const token = z.string().min(24).max(64).regex(/^[A-Za-z0-9_-]+$/);
const drawings = z.record(z.string().uuid(), z.array(z.unknown()).max(400)).refine((d) => Object.keys(d).length <= 100).optional();
const images = z.record(z.string().uuid(), z.array(z.object({ page: z.number().int().min(1).max(500), data: z.string().max(2_100_000) })).max(6)).refine((d) => Object.keys(d).length <= 24).optional();
const answers = z.record(z.string().uuid(), z.string().max(MAX_TYPED_CHARS * 2)).refine((a) => Object.keys(a).length <= 300);

export const loadTypedTest = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string }) => z.object({ token }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadTyped } = await import("./typed.server");
    return loadTyped(supabaseAdmin, data.token);
  });

export const saveTypedAnswers = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; answers: Record<string, string>; drawings?: Record<string, unknown[]> }) => z.object({ token, answers, drawings }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveTypedDraft } = await import("./typed.server");
    return saveTypedDraft(supabaseAdmin, data.token, data.answers, data.drawings ?? {});
  });

export const handInTypedAnswers = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; answers: Record<string, string>; drawings?: Record<string, unknown[]>; images?: Record<string, { page: number; data: string }[]> }) => z.object({ token, answers, drawings, images }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { submitTyped } = await import("./typed.server");
    const r = await submitTyped(supabaseAdmin, data.token, data.answers, "link", data.drawings ?? {}, data.images ?? {});
    return { answered: r.answered, questions: r.questions };
  });

/** Makes a link for each of these students that has none yet. Returns every link of the assessment. */
export const createTypedLinks = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; studentIds: string[] }) => z.object({ assessmentId: z.string().uuid(), studentIds: z.array(z.string().uuid()).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: a } = await context.supabase.from("assessments").select("id, class_id").eq("id", data.assessmentId).maybeSingle();
    if (!a) throw new Error("Assessment not found");
    const { data: students } = data.studentIds.length
      ? await context.supabase.from("students").select("id").eq("class_id", a.class_id).in("id", data.studentIds)
      : { data: [] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: have } = await supabaseAdmin.from("typed_links").select("student_id").eq("assessment_id", a.id);
    const existing = new Set((have ?? []).map((l) => l.student_id));
    const rows = (students ?? []).filter((s) => !existing.has(s.id)).map((s) => ({ teacher_id: context.userId, assessment_id: a.id, student_id: s.id, token: newToken() }));
    if (rows.length) {
      const { error } = await supabaseAdmin.from("typed_links").upsert(rows, { onConflict: "assessment_id,student_id", ignoreDuplicates: true });
      if (error) throw new Error("Couldn't make the links");
    }
    const { data: links } = await supabaseAdmin.from("typed_links").select("student_id, token").eq("assessment_id", a.id);
    return { links: links ?? [] };
  });

/** Lets a student hand in again: the link opens for typing with their answers so far. Their marked paper stays until they do. */
export const reopenTypedLink = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; studentId: string }) => z.object({ assessmentId: z.string().uuid(), studentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: link } = await context.supabase.from("typed_links").select("id").eq("assessment_id", data.assessmentId).eq("student_id", data.studentId).maybeSingle();
    if (!link) throw new Error("Link not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("typed_links").update({ submitted_at: null, submitted_via: null, updated_at: new Date().toISOString() }).eq("id", link.id);
    return { ok: true };
  });

/** A fillable PDF the teacher uploaded: its answers, read in the browser, handed in for the student it was made for. */
export const handInTypedPdf = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; token: string; answers: Record<string, string>; images?: Record<string, { page: number; data: string }[]> }) => z.object({ assessmentId: z.string().uuid(), token, answers, images }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: link } = await context.supabase.from("typed_links").select("id, student_id").eq("assessment_id", data.assessmentId).eq("token", data.token).maybeSingle();
    if (!link) throw new Error("This PDF was made for a different test.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { submitTyped } = await import("./typed.server");
    const r = await submitTyped(supabaseAdmin, data.token, data.answers, "pdf", {}, data.images ?? {});
    return { studentId: link.student_id, answered: r.answered, questions: r.questions };
  });
