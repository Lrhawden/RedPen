import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAppAdmin } from "./admin-access";

/**
 * Reads the handwritten name from the top strip of one scanned front page, for the teacher to
 * confirm when sorting scans by name. Refused unless the teacher has turned on AI name reading.
 * Only the strip is sent; the class list stays in the app and matching happens there.
 */
export const readNameStrip = createServerFn({ method: "POST" })
  .middleware([requireAppAdmin])
  .inputValidator((d: { assessmentId: string; image: string }) =>
    z.object({ assessmentId: z.string().uuid(), image: z.string().min(100).max(1_500_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: profile } = await context.supabase.from("profiles").select("read_names_with_ai").eq("id", context.userId).maybeSingle();
    if (!profile?.read_names_with_ai) throw new Error("AI name reading is turned off in Settings.");
    const { data: a } = await context.supabase.from("assessments").select("id").eq("id", data.assessmentId).maybeSingle();
    if (!a) throw new Error("Assessment not found");
    const { readName } = await import("./name-read.server");
    return { name: await readName(context.userId, data.image) };
  });
