/** Pure: compare a teacher's blind pilot marks with the AI. */
export interface PilotAnswer {
  answer_id: string; script_id: string; student: string; question: string; type: string | null;
  pilot_marks: number | null; marks: number | null; strict_marks: number | null; transcription_edited: boolean;
}
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

export function pilotStats(rows: PilotAnswer[]) {
  const cmp = rows.filter((r) => r.pilot_marks != null && r.marks != null);
  const exact = cmp.filter((r) => r.pilot_marks === r.marks).length;
  const within1 = cmp.filter((r) => Math.abs(r.pilot_marks! - r.marks!) <= 1).length;
  const types = new Map<string, { n: number; exact: number }>();
  for (const r of cmp) { const t = r.type ?? "other"; const c = types.get(t) ?? { n: 0, exact: 0 }; c.n++; if (r.pilot_marks === r.marks) c.exact++; types.set(t, c); }
  const strictCmp = cmp.filter((r) => r.strict_marks != null);
  const strictExact = strictCmp.filter((r) => r.strict_marks === r.pilot_marks).length;
  const ensembleExact = strictCmp.filter((r) => r.marks === r.pilot_marks).length;
  const edited = rows.filter((r) => r.transcription_edited).length;
  return {
    compared: cmp.length,
    exactPct: pct(exact, cmp.length),
    within1Pct: pct(within1, cmp.length),
    byType: [...types].map(([type, v]) => ({ type, compared: v.n, exactPct: pct(v.exact, v.n) })).sort((a, b) => a.type.localeCompare(b.type)),
    strictExactPct: pct(strictExact, strictCmp.length),
    ensembleExactPct: pct(ensembleExact, strictCmp.length),
    editedPct: pct(edited, rows.length),
    disagreements: cmp.filter((r) => r.pilot_marks !== r.marks)
      .map((r) => ({ answer_id: r.answer_id, script_id: r.script_id, student: r.student, question: r.question, teacher: r.pilot_marks!, ai: r.marks!, gap: Math.abs(r.pilot_marks! - r.marks!) }))
      .sort((a, b) => b.gap - a.gap || a.student.localeCompare(b.student)).slice(0, 15),
  };
}
export type PilotStats = ReturnType<typeof pilotStats>;

export interface ProfilePilotAnswer extends PilotAnswer { model_profile: string; marking_mode: string }

/** Current-run side-by-side comparison. Reading accuracy is explicitly the unedited-reading proxy. */
export function pilotProfileStats(rows: ProfilePilotAnswer[], creditsByScript: Record<string, number>) {
  const groups = new Map<string, ProfilePilotAnswer[]>();
  for (const row of rows) {
    const key = `${row.model_profile}/${row.marking_mode}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].map(([key, items]) => {
    const stats = pilotStats(items);
    const scriptIds = [...new Set(items.map((r) => r.script_id))];
    const credits = scriptIds.reduce((n, id) => n + (creditsByScript[id] ?? 0), 0);
    return {
      key,
      profile: key.split("/")[0] ?? "premium",
      mode: key.split("/")[1] ?? "standard",
      scripts: scriptIds.length,
      compared: stats.compared,
      exactPct: stats.exactPct,
      readingAccuracyPct: pct(items.length - items.filter((r) => r.transcription_edited).length, items.length),
      creditsPerScript: scriptIds.length ? Math.round((credits / scriptIds.length) * 1e6) / 1e6 : null,
    };
  }).sort((a, b) => a.key.localeCompare(b.key));
}
