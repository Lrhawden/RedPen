import { estimateCostUsd } from "./ai/models";
import { modelsFor, type MarkingMode, type ModelProfile } from "./ai/profiles";

export interface CallAverage {
  kind: string;
  role: string;
  input_tokens: number | null;
  output_tokens: number | null;
}

export interface EstimateInput {
  profile: ModelProfile;
  mode: MarkingMode;
  scripts: number;
  pagesPerScript: number;
  questionsPerScript: number;
  history: CallAverage[];
}

const fallback: Record<string, { input: number; output: number }> = {
  "read_page/readerA": { input: 3500, output: 900 },
  "read_page/readerB": { input: 3500, output: 900 },
  "mark_script/Strict": { input: 5000, output: 1800 },
  "mark_script/Meaning": { input: 5000, output: 1800 },
  "mark_script/Sceptic": { input: 5000, output: 1800 },
  "referee/Referee": { input: 4500, output: 900 },
  "feedback/Feedback": { input: 4500, output: 900 },
};

/** Planning estimate: historical token averages, re-priced using the selected profile's models. Credits are US dollars at list prices. */
export function estimateClassSet({ profile, mode, scripts, pagesPerScript, questionsPerScript, history }: EstimateInput) {
  const models = modelsFor(profile);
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
  const secondReader = profile === "premium" && mode !== "quick" ? 1 : profile === "economy" ? ratio("read_page", "readerB", "readerA", 0.5) : 0;
  const sceptic = mode === "thorough" ? 1 : mode === "standard" ? ratio("mark_script", "Sceptic", "Strict", 0.5) : 0;
  const refereeCalls = groups.get("referee/Referee")?.length ?? 0;
  const strictCalls = groups.get("mark_script/Strict")?.length ?? 0;
  const referee = mode === "quick" ? 0 : refereeCalls && strictCalls ? Math.min(1, refereeCalls / strictCalls) : 0.25;
  const specs = [
    { kind: "read_page", role: "readerA", model: models.readerA, calls: scripts * pagesPerScript },
    { kind: "read_page", role: "readerB", model: models.readerB, calls: scripts * pagesPerScript * secondReader },
    { kind: "mark_script", role: "Strict", model: models.markerA, calls: scripts },
    ...(mode === "quick" ? [] : [{ kind: "mark_script", role: "Meaning", model: models.markerB, calls: scripts }]),
    ...(sceptic ? [{ kind: "mark_script", role: "Sceptic", model: models.sceptic, calls: scripts * sceptic }] : []),
    ...(referee ? [{ kind: "referee", role: "Referee", model: models.referee, calls: scripts * referee }] : []),
    { kind: "feedback", role: "Feedback", model: models.feedback, calls: scripts },
  ];
  let credits = 0;
  let historicalRoles = 0;
  for (const spec of specs) {
    if (!spec.calls) continue;
    const avg = average(spec.kind, spec.role);
    if (avg.historical) historicalRoles++;
    credits += (estimateCostUsd(spec.model, avg.input, avg.output) ?? 0) * spec.calls;
  }
  return { credits: Math.round(credits * 1e6) / 1e6, historicalRoles, totalRoles: specs.filter((s) => s.calls > 0).length };
}
