import { estimateCostUsd } from "./ai/models";
import { MARKING_MODELS } from "./ai/profiles";

export interface CallAverage {
  kind: string;
  role: string;
  input_tokens: number | null;
  output_tokens: number | null;
}

export interface EstimateInput {
  scripts: number;
  pagesPerScript: number;
  questionsPerScript: number;
  /** How many of the paper's questions are extended answers, which the strongest models read and mark. */
  extendedQuestions: number;
  history: CallAverage[];
}

const fallback: Record<string, { input: number; output: number }> = {
  "read_page/readerA": { input: 3500, output: 900 },
  "read_page/readerB": { input: 3500, output: 900 },
  "mark_script/Strict": { input: 5000, output: 1800 },
  "mark_script/Strict extended": { input: 5000, output: 500 },
  "mark_script/Meaning": { input: 5000, output: 1800 },
  "mark_script/Sceptic": { input: 5000, output: 900 },
  "referee/Referee": { input: 4500, output: 900 },
  "feedback/Feedback": { input: 4500, output: 900 },
};

/** Planning estimate: historical token averages, priced for the model each job runs on. Credits are US dollars at list prices. */
export function estimateClassSet({ scripts, pagesPerScript, questionsPerScript, extendedQuestions, history }: EstimateInput) {
  const models = MARKING_MODELS;
  const scale = Math.max(1, questionsPerScript / 12);
  const groups = new Map<string, CallAverage[]>();
  for (const row of history) groups.set(`${row.kind}/${row.role}`, [...(groups.get(`${row.kind}/${row.role}`) ?? []), row]);
  const average = (kind: string, role: string) => {
    const rows = groups.get(`${kind}/${role}`) ?? [];
    const usable = rows.filter((r) => r.input_tokens != null && r.output_tokens != null);
    const fb = fallback[`${kind}/${role}`] ?? { input: 4000, output: 1000 };
    return {
      input: usable.length ? usable.reduce((n, r) => n + (r.input_tokens ?? 0), 0) / usable.length : fb.input * (kind === "read_page" ? 1 : scale),
      output: usable.length ? usable.reduce((n, r) => n + (r.output_tokens ?? 0), 0) / usable.length : fb.output * (kind === "read_page" ? 1 : scale),
      historical: usable.length > 0,
    };
  };
  const ratio = (kind: string, role: string, denominatorRole: string, fallbackRatio: number) => {
    const n = groups.get(`${kind}/${role}`)?.length ?? 0;
    const d = groups.get(`${kind}/${denominatorRole}`)?.length ?? 0;
    return n && d ? Math.min(1, n / d) : fallbackRatio;
  };
  const extended = Math.max(0, extendedQuestions);
  // A page that holds an extended answer is read again by the strongest reader; assume one such page per extended answer.
  const bestReadPages = Math.min(pagesPerScript, extended);
  const secondReadPages = Math.max(0, pagesPerScript * ratio("read_page", "readerB", "readerA", 0.5) - bestReadPages);
  // The Sceptic sees every extended answer; otherwise only what Strict and Meaning leave unresolved.
  const sceptic = extended ? 1 : ratio("mark_script", "Sceptic", "Strict", 0.5);
  const refereeCalls = groups.get("referee/Referee")?.length ?? 0;
  const strictCalls = groups.get("mark_script/Strict")?.length ?? 0;
  const referee = refereeCalls && strictCalls ? Math.min(1, refereeCalls / strictCalls) : 0.25;
  const specs = [
    { kind: "read_page", role: "readerA", model: models.reader, calls: scripts * pagesPerScript },
    { kind: "read_page", role: "readerB", model: models.secondReader, calls: scripts * secondReadPages },
    { kind: "read_page", role: "readerB", model: models.extendedReader, calls: scripts * bestReadPages },
    { kind: "mark_script", role: "Strict", model: models.marker, calls: scripts },
    { kind: "mark_script", role: "Strict extended", model: models.extendedMarker, calls: extended ? scripts : 0 },
    { kind: "mark_script", role: "Meaning", model: models.meaning, calls: scripts },
    { kind: "mark_script", role: "Sceptic", model: models.sceptic, calls: scripts * sceptic },
    { kind: "referee", role: "Referee", model: models.referee, calls: scripts * referee },
    { kind: "feedback", role: "Feedback", model: models.feedback, calls: scripts },
  ].filter((s) => s.calls > 0);
  let credits = 0;
  const roles = new Map<string, boolean>();
  for (const spec of specs) {
    const avg = average(spec.kind, spec.role);
    roles.set(`${spec.kind}/${spec.role}`, avg.historical);
    credits += (estimateCostUsd(spec.model, avg.input, avg.output) ?? 0) * spec.calls;
  }
  return { credits: Math.round(credits * 1e6) / 1e6, historicalRoles: [...roles.values()].filter(Boolean).length, totalRoles: roles.size };
}
