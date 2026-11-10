import { APPEND_WINDOW_MS, canAppend, inboxCodes, pickAttachments, senderAllowed, senderEmail, type PostmarkInbound } from "./inbound";
type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

const bytesOf = (b64: string) => { const bin = atob(b64.replace(/\s/g, "")); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

/** Never throws for bad email content; returns a short outcome for logs (no personal data). */
export async function handleInbound(admin: Admin, m: PostmarkInbound, domain: string): Promise<string> {
  const codes = inboxCodes(m, domain);
  if (!codes.length) return "no-recipient";
  const { data: a } = await admin.from("assessments").select("id, teacher_id").in("inbox_code", codes).limit(1).maybeSingle();
  if (!a) return "unknown-inbox";
  const sender = senderEmail(m);
  const [{ data: prof }, { data: user }] = await Promise.all([
    admin.from("profiles").select("allowed_sender_domains").eq("id", a.teacher_id).maybeSingle(),
    admin.auth.admin.getUserById(a.teacher_id),
  ]);
  const base = { teacher_id: a.teacher_id, assessment_id: a.id, source: "email", sender_email: sender || null };
  if (!senderAllowed(sender, user?.user?.email, prof?.allowed_sender_domains ?? [])) {
    await admin.from("batches").insert({ ...base, status: "rejected", file_paths: [], error: "Sender isn't allowed. Add their domain in Settings → Scan by email." });
    return "rejected-sender";
  }
  const picked = pickAttachments(m.Attachments);
  if ("error" in picked) {
    await admin.from("batches").insert({ ...base, status: "error", file_paths: [], error: picked.error });
    return "bad-attachments";
  }
  const now = Date.now();
  const { data: recent } = await admin.from("batches").select("id, status, sender_email, created_at, source, file_paths")
    .eq("assessment_id", a.id).eq("source", "email").eq("status", "received").eq("sender_email", sender)
    .gte("created_at", new Date(now - APPEND_WINDOW_MS).toISOString()).order("created_at", { ascending: false }).limit(1);
  const existing = recent?.[0] && canAppend(recent[0], sender, now) ? recent[0] : null;
  const batchId = existing?.id ?? crypto.randomUUID();
  const paths: string[] = [];
  const offset = existing?.file_paths.length ?? 0;
  try {
    for (const [i, f] of picked.files.entries()) {
      const path = `${a.teacher_id}/${batchId}/${String(offset + i + 1).padStart(3, "0")}-${f.name}`;
      const { error } = await admin.storage.from("scans").upload(path, bytesOf(f.content), { contentType: f.contentType, upsert: true });
      if (error) throw new Error("Couldn't store an attachment");
      paths.push(path);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Upload failed";
    if (existing) await admin.from("batches").update({ error: msg }).eq("id", batchId);
    else await admin.from("batches").insert({ ...base, id: batchId, status: "error", file_paths: paths, error: msg });
    return "upload-failed";
  }
  if (existing) {
    // Re-read to avoid losing paths if two emails land together.
    const { data: cur } = await admin.from("batches").select("file_paths").eq("id", batchId).single();
    await admin.from("batches").update({ file_paths: [...(cur?.file_paths ?? []), ...paths] }).eq("id", batchId);
    return "appended";
  }
  await admin.from("batches").insert({ ...base, id: batchId, status: "received", file_paths: paths });
  return "created";
}
