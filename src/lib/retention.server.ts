import { ARCHIVE_GRACE_DAYS, isExpired } from "./retention";
type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
const LIMIT = 1000;
const DAY_MS = 86_400_000;
/** Archived assessment ids per request, to keep the request short. */
const ARCHIVED_CHUNK = 50;

async function removeObjects(admin: Admin, bucket: string, paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`Couldn't delete files from ${bucket}`);
  }
}

/** Pages fetched per table in one run, so a large backlog is worked off over several days instead of timing out. */
const MAX_PAGES = 20;

/**
 * Works through candidates oldest first, a page at a time. Rows that are not yet due (their teacher
 * keeps scans longer than the shortest setting) are stepped over by moving on from the last row's
 * date, so they cannot hold up the due rows behind them, and the request never has to list them.
 */
export async function drainRetentionCandidates<T extends { id: string; created_at: string }>(
  fetchRows: (after: string | null) => Promise<T[]>,
  eligible: (row: T) => boolean,
  processRows: (rows: T[]) => Promise<void>,
  pageSize = LIMIT,
): Promise<number> {
  let after: string | null = null;
  let processed = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await fetchRows(after);
    if (!rows.length) break;
    const gone = rows.filter(eligible);
    if (gone.length) {
      await processRows(gone);
      processed += gone.length;
    }
    if (rows.length < pageSize) break;
    after = rows[rows.length - 1]!.created_at;
  }
  return processed;
}

/** Deletes expired scan images, crops and uploads. Marks, transcriptions and feedback are kept. */
export async function runRetention(admin: Admin, now = Date.now()) {
  const [profileResult, assessmentResult] = await Promise.all([
    admin.from("profiles").select("id, retention_days"),
    admin.from("assessments").select("id, teacher_id, archived_at"),
  ]);
  if (profileResult.error || assessmentResult.error) throw new Error("Couldn't check retention settings");
  const profiles = profileResult.data;
  const assessments = assessmentResult.data;
  const days = new Map((profiles ?? []).map((p) => [p.id, p.retention_days]));
  const asmt = new Map((assessments ?? []).map((a) => [a.id, a]));
  const shortestDays = Math.min(90, ...(profiles ?? []).map((p) => p.retention_days && p.retention_days > 0 ? p.retention_days : 90));
  const retentionCutoff = new Date(now - shortestDays * DAY_MS).toISOString();
  const archiveCutoff = now - ARCHIVE_GRACE_DAYS * DAY_MS;
  const archivedIds = (assessments ?? []).filter((a) => a.archived_at && Date.parse(a.archived_at) < archiveCutoff).map((a) => a.id);
  // Two ways a row can be due: older than the shortest retention setting, or in a long-archived assessment.
  // Each is a plain filter run on its own pass. They are not combined in one "or" because the assessment
  // sits on a joined table for three of the four tables, and a single "or" cannot span tables.
  type Narrowable = { lt(column: string, value: string): unknown; in(column: string, values: string[]): unknown };
  const passes = (assessmentColumn: string): (<Q>(query: Q) => Q)[] => [
    <Q,>(query: Q) => (query as unknown as Narrowable).lt("created_at", retentionCutoff) as Q,
    ...Array.from({ length: Math.ceil(archivedIds.length / ARCHIVED_CHUNK) }, (_, i) => archivedIds.slice(i * ARCHIVED_CHUNK, (i + 1) * ARCHIVED_CHUNK))
      .map((ids) => <Q,>(query: Q) => (query as unknown as Narrowable).in(assessmentColumn, ids) as Q),
  ];
  const expired = (teacher: string, assessmentId: string, created: string) => isExpired(created, days.get(teacher), asmt.get(assessmentId)?.archived_at, now);
  const out = { batchFiles: 0, batchPages: 0, scriptPages: 0, crops: 0, purged: 0 };

  for (const narrow of passes("assessment_id")) await drainRetentionCandidates(async (after) => {
    let query = narrow(admin.from("batches").select("id, teacher_id, assessment_id, created_at, file_paths"))
      .not("file_paths", "eq", "{}")
      .order("created_at")
      .limit(LIMIT);
    if (after) query = query.gt("created_at", after);
    const { data, error } = await query;
    if (error) throw new Error("Couldn't check expired uploads");
    return data ?? [];
  }, (b) => expired(b.teacher_id, b.assessment_id, b.created_at), async (gone) => {
    for (const b of gone) {
      await removeObjects(admin, "scans", b.file_paths);
      const { error } = await admin.from("batches").update({ file_paths: [] }).eq("id", b.id);
      if (error) throw new Error("Couldn't clear expired uploads");
      out.batchFiles += b.file_paths.length;
    }
  });

  for (const narrow of passes("batches.assessment_id")) out.batchPages += await drainRetentionCandidates(async (after) => {
    let query = narrow(admin.from("batch_pages").select("id, teacher_id, created_at, image_path, thumb_path, batches!inner(assessment_id)"))
      .not("image_path", "is", null)
      .order("created_at")
      .limit(LIMIT);
    if (after) query = query.gt("created_at", after);
    const { data, error } = await query;
    if (error) throw new Error("Couldn't check expired batch pages");
    return data ?? [];
  }, (p) => expired(p.teacher_id, (p.batches as unknown as { assessment_id: string }).assessment_id, p.created_at), async (gone) => {
    await removeObjects(admin, "scans", gone.flatMap((p) => [p.image_path, p.thumb_path]).filter((x): x is string => !!x));
    const { error } = await admin.from("batch_pages").update({ image_path: null, thumb_path: null }).in("id", gone.map((p) => p.id));
    if (error) throw new Error("Couldn't clear expired batch pages");
  });

  for (const narrow of passes("scripts.assessment_id")) out.scriptPages += await drainRetentionCandidates(async (after) => {
    let query = narrow(admin.from("script_pages").select("id, teacher_id, created_at, image_path, thumb_path, scripts!inner(assessment_id)"))
      .not("image_path", "is", null)
      .order("created_at")
      .limit(LIMIT);
    if (after) query = query.gt("created_at", after);
    const { data, error } = await query;
    if (error) throw new Error("Couldn't check expired script pages");
    return data ?? [];
  }, (p) => expired(p.teacher_id, (p.scripts as unknown as { assessment_id: string }).assessment_id, p.created_at), async (gone) => {
    await removeObjects(admin, "scans", gone.flatMap((p) => [p.image_path, p.thumb_path]).filter((x): x is string => !!x));
    const { error } = await admin.from("script_pages").update({ image_path: null, thumb_path: null }).in("id", gone.map((p) => p.id));
    if (error) throw new Error("Couldn't clear expired script pages");
  });

  for (const narrow of passes("scripts.assessment_id")) out.crops += await drainRetentionCandidates(async (after) => {
    let query = narrow(admin.from("answer_crops").select("id, teacher_id, created_at, image_path, scripts!inner(assessment_id)"))
      .not("image_path", "is", null)
      .order("created_at")
      .limit(LIMIT);
    if (after) query = query.gt("created_at", after);
    const { data, error } = await query;
    if (error) throw new Error("Couldn't check expired answer crops");
    return data ?? [];
  }, (c) => expired(c.teacher_id, (c.scripts as unknown as { assessment_id: string }).assessment_id, c.created_at), async (gone) => {
    await removeObjects(admin, "crops", gone.map((c) => c.image_path!));
    const { error } = await admin.from("answer_crops").update({ image_path: null }).in("id", gone.map((c) => c.id));
    if (error) throw new Error("Couldn't clear expired answer crops");
  });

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
