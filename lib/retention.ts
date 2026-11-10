/** Pure retention rule: scans and crops go after the teacher's retention period,
 * or 30 days after the assessment is archived, whichever is sooner. */
export const ARCHIVE_GRACE_DAYS = 30;
const DAY = 86_400_000;
export function isExpired(createdAt: string, retentionDays: number | null | undefined, archivedAt: string | null | undefined, now: number): boolean {
  const days = retentionDays && retentionDays > 0 ? retentionDays : 90;
  if (now - new Date(createdAt).getTime() > days * DAY) return true;
  return !!archivedAt && now - new Date(archivedAt).getTime() > ARCHIVE_GRACE_DAYS * DAY;
}
