/**
 * Sorting the answers flagged for the teacher, so the ones that matter come first. Pure; no I/O.
 *
 * A teacher found that some flags turn out to be nothing (a 6-mark answer flagged as routine, a diagram
 * the markers agreed on) while others change a mark (an answer not found, markers two marks apart).
 * Each flagged answer is given:
 * - its types: Reading (the handwriting or where it was found), Marking (the markers were unsure or
 *   disagreed) and Routine (always checked by rule: extended answers and diagrams);
 * - its severity: how many marks could change. High when the whole answer is in doubt or markers were
 *   two or more marks apart, Medium when one mark could change, Low when it is a routine check only;
 * - its uncertainty: how sure the app is of the mark. High when the reading is in doubt or the markers
 *   split, Medium for a single sign such as "AI unsure" or a possible misread, Low for a routine check.
 * All from the flags themselves and the markers' own marks; nothing is asked of a model.
 */
export type ReviewType = "reading" | "marking" | "routine";
export type Level = "high" | "medium" | "low";

export const TYPE_LABEL: Record<ReviewType, string> = { reading: "Reading", marking: "Marking", routine: "Routine check" };
export const LEVEL_LABEL: Record<Level, string> = { high: "High", medium: "Medium", low: "Low" };
const RANK: Record<Level, number> = { high: 3, medium: 2, low: 1 };

interface Rule { type: ReviewType; severity: Level; uncertainty: Level }
/** What each flag the app sets means. A flag not listed counts as a Marking flag of medium weight. */
const RULES: Record<string, Rule> = {
  "answer not found": { type: "reading", severity: "high", uncertainty: "high" },
  "writing found but not read": { type: "reading", severity: "high", uncertainty: "high" },
  "hard to read": { type: "reading", severity: "high", uncertainty: "high" },
  "readers disagree": { type: "reading", severity: "medium", uncertainty: "high" },
  "unclear handwriting": { type: "reading", severity: "medium", uncertainty: "medium" },
  "possible misread": { type: "reading", severity: "medium", uncertainty: "medium" },
  "located on whole page — check": { type: "reading", severity: "medium", uncertainty: "medium" },
  "teacher's mark not read": { type: "reading", severity: "medium", uncertainty: "medium" },
  "markers disagreed": { type: "marking", severity: "medium", uncertainty: "high" },
  "calculation doesn't add up": { type: "marking", severity: "high", uncertainty: "medium" },
  "AI unsure": { type: "marking", severity: "medium", uncertainty: "medium" },
  "differs from teacher's mark": { type: "marking", severity: "medium", uncertainty: "low" },
  "6-mark question": { type: "routine", severity: "low", uncertainty: "low" },
  "6-mark question, markers differed": { type: "marking", severity: "medium", uncertainty: "medium" },
  "random check": { type: "routine", severity: "low", uncertainty: "low" },
  "graph or diagram": { type: "routine", severity: "low", uncertainty: "low" },
};
const OTHER: Rule = { type: "marking", severity: "medium", uncertainty: "medium" };

export interface Triage { types: ReviewType[]; severity: Level; uncertainty: Level; /** How many marks the markers were apart (0 when one marker or all agreed). */ spread: number }

const max = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

/**
 * One flagged answer. `markerMarks` are the marks each AI marker gave it: a spread of two or more
 * makes it high severity and high uncertainty whatever the flags say, a spread of one at least medium.
 */
export function triage(reasons: string[], markerMarks: number[] = []): Triage {
  const rules = reasons.map((r) => RULES[r] ?? OTHER);
  if (!rules.length) rules.push({ type: "routine", severity: "low", uncertainty: "low" });
  const spread = markerMarks.length > 1 ? Math.max(...markerMarks) - Math.min(...markerMarks) : 0;
  let severity = rules.map((r) => r.severity).reduce(max);
  let uncertainty = rules.map((r) => r.uncertainty).reduce(max);
  if (spread >= 2) { severity = "high"; uncertainty = "high"; }
  else if (spread === 1) { severity = max(severity, "medium"); uncertainty = max(uncertainty, "medium"); }
  const order: ReviewType[] = ["reading", "marking", "routine"];
  return { types: order.filter((t) => rules.some((r) => r.type === t)), severity, uncertainty, spread };
}

/** A group of alike answers is as serious as its most serious answer. */
export function triageGroup(items: Triage[]): Triage {
  return {
    types: (["reading", "marking", "routine"] as ReviewType[]).filter((t) => items.some((i) => i.types.includes(t))),
    severity: items.map((i) => i.severity).reduce(max, "low"),
    uncertainty: items.map((i) => i.uncertainty).reduce(max, "low"),
    spread: Math.max(0, ...items.map((i) => i.spread)),
  };
}

export interface ReviewFilter { types: ReviewType[]; severities: Level[]; uncertainties: Level[] }
export const ALL_FILTER: ReviewFilter = { types: ["reading", "marking", "routine"], severities: ["high", "medium", "low"], uncertainties: ["high", "medium", "low"] };

/** Whether a flagged answer or group passes the filter: any of its types, and its severity and uncertainty. */
export function passes(t: Triage, f: ReviewFilter): boolean {
  return t.types.some((x) => f.types.includes(x)) && f.severities.includes(t.severity) && f.uncertainties.includes(t.uncertainty);
}

export type ReviewSort = "paper" | "severity" | "uncertainty" | "students";
/** Most serious first; ties keep paper order. `size` is how many students a group covers. */
export function compareTriage(sort: ReviewSort, a: { t: Triage; order: number; size: number }, b: { t: Triage; order: number; size: number }): number {
  const bySeverity = RANK[b.t.severity] - RANK[a.t.severity] || b.t.spread - a.t.spread;
  const byUncertainty = RANK[b.t.uncertainty] - RANK[a.t.uncertainty];
  const primary = sort === "severity" ? bySeverity || byUncertainty : sort === "uncertainty" ? byUncertainty || bySeverity : sort === "students" ? b.size - a.size || bySeverity : 0;
  return primary || a.order - b.order;
}
