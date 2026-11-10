import type { Tables } from "@/integrations/supabase/types";
export type AiJob = Tables<"ai_jobs">;
export type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
export interface JobContext {
  admin: Admin;
  job: AiJob;
}
