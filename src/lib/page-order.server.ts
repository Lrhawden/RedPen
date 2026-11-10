import { callModel, type Part } from "./ai/call-model.server";
import { INTAKE_MODELS } from "./ai/profiles";
import { orderPagesSchema } from "./ai/schemas";
import { MAX_PAGES_TO_ORDER, ORDER_PROMPT, validOrder } from "./page-order";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

/**
 * Ask the model which order a student's uploaded pages belong in.
 * Returns zero-based positions into `paths`, or null when there is nothing to do or the answer can't be trusted.
 */
export async function suggestPageOrder(admin: Admin, o: { teacherId: string; paths: string[]; questionNumbers: string[] }): Promise<number[] | null> {
  const count = o.paths.length;
  if (count < 2 || count > MAX_PAGES_TO_ORDER) return null;
  const parts: Part[] = [{ type: "text", text: ORDER_PROMPT(count, o.questionNumbers) }];
  for (let i = 0; i < count; i++) {
    const { data, error } = await admin.storage.from("scans").download(o.paths[i]!);
    if (error || !data) throw new Error("Couldn't read a scanned page");
    const bytes = new Uint8Array(await data.arrayBuffer());
    let bin = "";
    for (let j = 0; j < bytes.length; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
    parts.push({ type: "text", text: `PAGE ${i + 1}:` }, { type: "image", base64: btoa(bin), mime: "image/jpeg" });
  }
  const out = await callModel({
    teacherId: o.teacherId, kind: "order_pages", role: "pageOrder", model: INTAKE_MODELS.pageOrder,
    system: "You put the pages of an exam paper in order. Reply with JSON only.",
    parts, schema: orderPagesSchema, maxTokens: 400,
  });
  return validOrder(out.order, count);
}
