import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";

export type Profile = Tables<"profiles">;
export type ClassRow = Tables<"classes">;
export type Student = Tables<"students">;
export type Rigour = "supportive" | "standard" | "exam";

export async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Not signed in");
  return data.user.id;
}

export const profileQuery = queryOptions({
  queryKey: ["profile"],
  queryFn: async () => {
    const uid = await currentUserId();
    const { data, error } = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
    if (error) throw error;
    // Admin comes from the separate roles list, never the profile row.
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: uid, _role: "admin" });
    if (data) return { ...data, is_admin: isAdmin === true };
    // Safety net if the sign-up trigger has not created the row
    const { data: created, error: e2 } = await supabase.from("profiles").insert({ id: uid }).select("*").single();
    if (e2) throw e2;
    return { ...created, is_admin: isAdmin === true };
  },
});

export const classesQuery = queryOptions({
  queryKey: ["classes"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("classes")
      .select("*, students(count)")
      .order("name");
    if (error) throw error;
    return data;
  },
});

export const classQuery = (id: string) =>
  queryOptions({
    queryKey: ["class", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("classes").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const studentsQuery = (classId: string) =>
  queryOptions({
    queryKey: ["students", classId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("students")
        .select("*")
        .eq("class_id", classId)
        .order("last_name")
        .order("first_name");
      if (error) throw error;
      return data;
    },
  });

export const RIGOUR_OPTIONS: { value: Rigour; label: string; hint: string; body: string }[] = [
  {
    value: "supportive",
    label: "Supportive",
    hint: "KS3 · lower sets",
    body: "Marks the idea even if the wording is loose. Feedback still teaches the key word.",
  },
  {
    value: "standard",
    label: "Standard",
    hint: "Most GCSE classes",
    body: "Credits scientific wording that means the same as the mark scheme.",
  },
  {
    value: "exam",
    label: "Exam-strict",
    hint: "Higher sets · mocks",
    body: "Marks exactly as an examiner would. Key words required.",
  },
];

export type Paper = Tables<"papers">;
export type Question = Tables<"questions">;
export type Guidance = Tables<"scheme_guidance">;
export type Board = "AQA" | "Edexcel" | "OCR";

export const papersQuery = queryOptions({
  queryKey: ["papers"],
  queryFn: async () => {
    const { data, error } = await supabase.from("papers").select("*, questions(count)").order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const paperQuery = (id: string) =>
  queryOptions({
    queryKey: ["paper", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("papers").select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const questionsQuery = (paperId: string) =>
  queryOptions({
    queryKey: ["questions", paperId],
    queryFn: async () => {
      const { data, error } = await supabase.from("questions").select("*").eq("paper_id", paperId).order("order_index");
      if (error) throw error;
      return data;
    },
  });

export const guidanceQuery = (paperId: string) =>
  queryOptions({
    queryKey: ["guidance", paperId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("scheme_guidance")
        .select("*, questions!inner(paper_id)")
        .eq("questions.paper_id", paperId);
      if (error) throw error;
      return data;
    },
  });

export type PaperPage = Tables<"paper_pages"> & { url?: string | null };
export type Region = Tables<"question_regions">;

export const pagesQuery = (paperId: string) =>
  queryOptions({
    queryKey: ["pages", paperId],
    queryFn: async () => {
      const { data, error } = await supabase.from("paper_pages").select("*").eq("paper_id", paperId).order("page_number");
      if (error) throw error;
      const paths = data.map((p) => p.image_path).filter((p): p is string => !!p);
      const { data: signed } = paths.length ? await supabase.storage.from("papers").createSignedUrls(paths, 3600) : { data: [] };
      const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
      return data.map((p) => ({ ...p, url: p.image_path ? urls.get(p.image_path) ?? null : null }));
    },
    staleTime: 30 * 60 * 1000,
  });

export const regionsQuery = (paperId: string) =>
  queryOptions({
    queryKey: ["regions", paperId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("question_regions")
        .select("*, questions!inner(paper_id)")
        .eq("questions.paper_id", paperId)
        .order("created_at");
      if (error) throw error;
      return data.map(({ questions: _q, ...r }) => r as Region);
    },
  });

export type Assessment = Tables<"assessments">;
export type Batch = Tables<"batches">;
export type BatchPage = Tables<"batch_pages">;

export const assessmentsQuery = queryOptions({
  queryKey: ["assessments"],
  queryFn: async () => {
    const { data, error } = await supabase.from("assessments").select("*, classes(name), papers(title)").order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

export const assessmentQuery = (id: string) =>
  queryOptions({
    queryKey: ["assessment", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("assessments").select("*, classes(*), papers(*)").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const batchesQuery = (assessmentId: string) =>
  queryOptions({
    queryKey: ["batches", assessmentId],
    queryFn: async () => {
      const { data, error } = await supabase.from("batches").select("*").eq("assessment_id", assessmentId).order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export const batchPagesQuery = (batchId: string) =>
  queryOptions({
    queryKey: ["batch_pages", batchId],
    queryFn: async () => {
      const { data, error } = await supabase.from("batch_pages").select("*").eq("batch_id", batchId).order("page_index");
      if (error) throw error;
      const paths = data.flatMap((p) => [p.image_path, p.thumb_path]).filter((p): p is string => !!p);
      const { data: signed } = paths.length ? await supabase.storage.from("scans").createSignedUrls(paths, 3600) : { data: [] };
      const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
      return data.map((p) => {
        const url = p.image_path ? urls.get(p.image_path) ?? null : null;
        return { ...p, url, thumbUrl: (p.thumb_path ? urls.get(p.thumb_path) : null) ?? url };
      });
    },
    staleTime: 30 * 60 * 1000,
  });

export const scriptsQuery = (assessmentId: string) =>
  queryOptions({
    queryKey: ["scripts", assessmentId],
    queryFn: async () => {
      const { data, error } = await supabase.from("scripts").select("*").eq("assessment_id", assessmentId);
      if (error) throw error;
      return data;
    },
  });

/** Every paper's status, for the line beside each assessment in the list (listStatus, marking-progress.ts). */
export const scriptStatusesQuery = queryOptions({
  queryKey: ["script-statuses"],
  queryFn: async () => {
    const { data, error } = await supabase.from("scripts").select("id, assessment_id, status, needs_review_count").limit(5000);
    if (error) throw error;
    return data;
  },
});

/**
 * Every reading and marking job of a class's papers, newest first: what the progress panel and the list of
 * papers are worked out from (marking-progress.ts). Refreshed every few seconds only while the class is
 * being worked on; whoever uses it says so with refetchInterval.
 */
export const classJobsQuery = (assessmentId: string) =>
  queryOptions({
    queryKey: ["class-jobs", assessmentId],
    queryFn: async () => {
      const { data: scripts, error: scriptError } = await supabase.from("scripts").select("id").eq("assessment_id", assessmentId);
      if (scriptError) throw scriptError;
      const ids = (scripts ?? []).map((s) => s.id);
      if (!ids.length) return [];
      const { data, error } = await supabase.from("ai_jobs").select("script_id, kind, status, created_at, updated_at, locked_at, run_after, attempts")
        .in("script_id", ids).order("updated_at", { ascending: false }).limit(3000);
      if (error) throw error;
      return data;
    },
  });
