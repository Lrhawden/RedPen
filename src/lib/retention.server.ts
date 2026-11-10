import { isExpired } from "./retention";
type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
const LIMIT = 1000;

async function removeObjects(admin: Admin, bucket: string, paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`Couldn't delete files from ${bucket}`);
  }
}

/** Deletes expired scan images, crops and uploads. Marks, transcriptions and feedback are kept. */
export async function runRetention(admin: Admin, now = Date.now()) {
  const [{ data: profiles }, { data: assessments }] = await Promise.all([
    admin.from("profiles").select("id, retention_days"),
    admin.from("assessments").select("id, teacher_id, archived_at"),
  ]);
  const days = new Map((profiles ?? []).map((p) => [p.id, p.retention_days]));
  const asmt = new Map((assessments ?? []).map((a) => [a.id, a]));
  const expired = (teacher: string, assessmentId: string, created: string) => isExpired(created, days.get(teacher), asmt.get(assessmentId)?.archived_at, now);
  const out = { batchFiles: 0, batchPages: 0, scriptPages: 0, crops: 0, purged: 0 };

  const { data: batches } = await admin.from("batches").select("id, teacher_id, assessment_id, created_at, file_paths").limit(LIMIT);
  for (const b of batches ?? []) if (b.file_paths.length && expired(b.teacher_id, b.assessment_id, b.created_at)) {
    await removeObjects(admin, "scans", b.file_paths);
    await admin.from("batches").update({ file_paths: [] }).eq("id", b.id);
    out.batchFiles += b.file_paths.length;
  }

  const { data: bps } = await admin.from("batch_pages").select("id, teacher_id, created_at, image_path, thumb_path, batches!inner(assessment_id)").not("image_path", "is", null).limit(LIMIT);
  const bpGone = (bps ?? []).filter((p) => expired(p.teacher_id, (p.batches as unknown as { assessment_id: string }).assessment_id, p.created_at));
  if (bpGone.length) {
    await removeObjects(admin, "scans", bpGone.flatMap((p) => [p.image_path, p.thumb_path]).filter((x): x is string => !!x));
    await admin.from("batch_pages").update({ image_path: null, thumb_path: null }).in("id", bpGone.map((p) => p.id));
    out.batchPages = bpGone.length;
  }

  const { data: sps } = await admin.from("script_pages").select("id, teacher_id, created_at, image_path, thumb_path, scripts!inner(assessment_id)").not("image_path", "is", null).limit(LIMIT);
  const spGone = (sps ?? []).filter((p) => expired(p.teacher_id, (p.scripts as unknown as { assessment_id: string }).assessment_id, p.created_at));
  if (spGone.length) {
    await removeObjects(admin, "scans", spGone.flatMap((p) => [p.image_path, p.thumb_path]).filter((x): x is string => !!x));
    await admin.from("script_pages").update({ image_path: null, thumb_path: null }).in("id", spGone.map((p) => p.id));
    out.scriptPages = spGone.length;
  }

  const { data: crops } = await admin.from("answer_crops").select("id, teacher_id, created_at, image_path, scripts!inner(assessment_id)").not("image_path", "is", null).limit(LIMIT);
  const cGone = (crops ?? []).filter((c) => expired(c.teacher_id, (c.scripts as unknown as { assessment_id: string }).assessment_id, c.created_at));
  if (cGone.length) {
    await removeObjects(admin, "crops", cGone.map((c) => c.image_path!));
    await admin.from("answer_crops").update({ image_path: null }).in("id", cGone.map((c) => c.id));
    out.crops = cGone.length;
  }

  out.purged = await drainPurge(admin);
  return out;
}

/** Removes files belonging to deleted students, classes, assessments and papers. */
export async function drainPurge(admin: Admin) {
  const { data } = await admin.from("storage_purge").select("id, bucket, path").order("id").limit(LIMIT);
  if (!data?.length) return 0;
  const byBucket = new Map<string, string[]>();
  for (const r of data) byBucket.set(r.bucket, [...(byBucket.get(r.bucket) ?? []), r.path]);
  for (const [bucket, paths] of byBucket) await removeObjects(admin, bucket, [...new Set(paths)]);
  await admin.from("storage_purge").delete().in("id", data.map((r) => r.id));
  return data.length;
}
