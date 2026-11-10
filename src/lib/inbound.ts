/** Pure helpers for scans emailed from a photocopier (Postmark inbound). */
export const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
export const APPEND_WINDOW_MS = 10 * 60 * 1000;
const TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

export interface PostmarkAddress { Email?: string; Name?: string }
export interface PostmarkAttachment { Name?: string; Content?: string; ContentType?: string; ContentLength?: number }
export interface PostmarkInbound {
  From?: string; FromFull?: PostmarkAddress;
  To?: string; ToFull?: PostmarkAddress[]; Cc?: string; CcFull?: PostmarkAddress[]; OriginalRecipient?: string;
  Attachments?: PostmarkAttachment[];
}

/** Constant-time string comparison (no early exit on mismatch). */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

const emailsIn = (s?: string) => (s ?? "").match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? [];

/** Inbox codes (local parts) of every recipient on our inbound domain. */
export function inboxCodes(m: PostmarkInbound, domain: string): string[] {
  const all = [
    ...(m.ToFull ?? []).map((a) => a.Email ?? ""), ...(m.CcFull ?? []).map((a) => a.Email ?? ""),
    ...emailsIn(m.To), ...emailsIn(m.Cc), ...emailsIn(m.OriginalRecipient),
  ];
  const d = domain.toLowerCase().replace(/^@/, "");
  const codes = all.map((e) => e.trim().toLowerCase()).filter((e) => e.endsWith(`@${d}`)).map((e) => e.slice(0, -(d.length + 1)).split("+")[0]!);
  return [...new Set(codes.filter(Boolean))];
}

export function senderEmail(m: PostmarkInbound): string {
  return (m.FromFull?.Email ?? emailsIn(m.From)[0] ?? "").trim().toLowerCase();
}

export function senderAllowed(sender: string, teacherEmail: string | null | undefined, domains: string[]): boolean {
  const s = sender.toLowerCase();
  if (!s.includes("@")) return false;
  if (teacherEmail && s === teacherEmail.toLowerCase()) return true;
  const host = s.split("@")[1]!;
  return domains.some((d) => d.trim().toLowerCase().replace(/^@/, "") === host);
}

const b64Bytes = (b64: string) => Math.floor((b64.replace(/\s/g, "").length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

export type ScanFile = { name: string; contentType: string; content: string; bytes: number };
/** Keeps PDF/JPG/PNG attachments; errors if there are none or they total over 40 MB. */
export function pickAttachments(atts: PostmarkAttachment[] | undefined): { files: ScanFile[] } | { error: string } {
  const files: ScanFile[] = [];
  for (const a of atts ?? []) {
    const name = (a.Name ?? "scan").replace(/[^\w.\-]+/g, "_").slice(-100);
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const ct = (a.ContentType ?? "").toLowerCase();
    const type = TYPES[ext] ?? Object.values(TYPES).find((t) => t === ct);
    if (!type || !a.Content) continue;
    files.push({ name, contentType: type, content: a.Content, bytes: b64Bytes(a.Content) });
  }
  if (!files.length) return { error: "The email had no PDF, JPG or PNG attachments." };
  const total = files.reduce((s, f) => s + f.bytes, 0);
  if (total > MAX_TOTAL_BYTES) return { error: `Attachments total ${Math.round(total / 1048576)} MB; the limit is 40 MB. Send the scan in smaller parts.` };
  return { files };
}

/** Whether a new email should be added to an existing batch. */
export function canAppend(b: { status: string | null; sender_email: string | null; created_at: string; source: string | null }, sender: string, now: number) {
  return b.source === "email" && b.status === "received" && (b.sender_email ?? "").toLowerCase() === sender && now - new Date(b.created_at).getTime() <= APPEND_WINDOW_MS;
}
