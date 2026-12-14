import { ILLUSTRATIONS } from "@/lib/illustrations";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SimilarAnswers } from "@/components/SimilarAnswers";
import { supabase } from "@/integrations/supabase/client";
import { groupByWording } from "@/lib/answer-similarity";
import { fetchAllPages } from "@/lib/query-pagination";
import { acceptFlaggedAnswers, applyMarkToAnswers } from "@/lib/similar-answers.functions";
import type { Question, Student } from "@/lib/data";
import { ALL_FILTER, LEVEL_LABEL, TYPE_LABEL, compareTriage, passes, triage, triageGroup, type Level, type ReviewFilter, type ReviewSort, type ReviewType, type Triage } from "@/lib/review-triage";

interface Flagged { id: string; question_id: string; script_id: string; transcription: string; marks: number | null; review_reasons: string[]; student_id: string | null }

/**
 * The class's flagged answers, question by question, with alike answers grouped so each group is
 * settled with one mark. After a group is settled, answers that say the same thing in other words,
 * here and in other classes on the paper, are offered the same mark.
 */
export function FlaggedByQuestion({ assessmentId, questions, students, returning, onReturned }: { assessmentId: string; questions: Question[]; students: Student[]; returning?: boolean; onReturned?: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const apply = useServerFn(applyMarkToAnswers);
  const [saveGuidance, setSaveGuidance] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [settled, setSettled] = useState<{ answerId: string; marks: number; questionId: string } | null>(null);
  const { data: flagged = [] } = useQuery({
    queryKey: ["flagged_answers", assessmentId],
    queryFn: async () => {
      const rows = await fetchAllPages(async (from, to) => {
        const { data, error } = await supabase.from("answers")
          .select("id, question_id, script_id, transcription, marks, review_reasons, scripts!inner(assessment_id, student_id, status)")
          .eq("scripts.assessment_id", assessmentId).in("scripts.status", ["marked", "reviewed"])
          .eq("needs_review", true).is("teacher_marks", null).order("id").range(from, to);
        if (error) throw error;
        return data;
      });
      return rows.map((r) => ({ ...r, student_id: (r.scripts as unknown as { student_id: string | null }).student_id })) as Flagged[];
    },
  });
  // The marks each AI marker gave, so an answer the markers were far apart on is ranked as serious.
  const ids = flagged.map((a) => a.id);
  const { data: markerMarks = new Map<string, number[]>() } = useQuery({
    queryKey: ["flagged_marker_marks", assessmentId, ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const out = new Map<string, number[]>();
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await supabase.from("passes").select("answer_id, marks").eq("pass_type", "mark").neq("role", "Rule").in("answer_id", ids.slice(i, i + 150));
        if (error) throw error;
        for (const p of data ?? []) if (p.marks != null) out.set(p.answer_id, [...(out.get(p.answer_id) ?? []), p.marks]);
      }
      return out;
    },
  });
  const [filter, setFilter] = useStoredFilter();
  const [sort, setSort] = useState<ReviewSort>("severity");
  const groups = useMemo(() => {
    const out: { q: Question; group: Flagged[]; t: Triage; order: number }[] = [];
    questions.forEach((q, qi) => groupByWording(flagged.filter((a) => a.question_id === q.id)).forEach((group, gi) => {
      out.push({ q, group, t: triageGroup(group.map((a) => triage(a.review_reasons, markerMarks.get(a.id)))), order: qi * 1000 + gi });
    }));
    return out;
  }, [questions, flagged, markerMarks]);
  const shown = useMemo(() => groups.filter((g) => passes(g.t, filter)).sort((a, b) => compareTriage(sort, { t: a.t, order: a.order, size: a.group.length }, { t: b.t, order: b.order, size: b.group.length })), [groups, filter, sort]);
  const byQuestion = useMemo(() => questions.map((q) => ({ q, items: shown.filter((g) => g.q.id === q.id) })).filter((x) => x.items.length), [questions, shown]);
  // Back from a script opened here: scroll to the same group if it is still open, else the one that followed it.
  const [highlight, setHighlight] = useState<string | null>(null);
  useEffect(() => {
    if (!returning || !flagged.length) return;
    const back = readReturn(assessmentId);
    const find = (ids: string[]) => shown.find((x) => x.group.some((a) => ids.includes(a.id)));
    const target = back ? (find(back.ids) ?? find(back.nextIds)) : undefined;
    const el = document.getElementById(target ? `flag-${target.group[0]!.id}` : "flagged-answers");
    if (el) {
      el.scrollIntoView({ block: "center" });
      if (target) { setHighlight(target.group[0]!.id); setTimeout(() => setHighlight(null), 2000); }
    }
    onReturned?.();
  }, [returning, flagged.length, shown, assessmentId, onReturned]);
  /** Opens the answer on the student's script, remembering where to come back to. */
  const remember = (g: Flagged[]) => {
    const i = shown.findIndex((x) => x.group === g);
    saveReturn(assessmentId, { ids: g.map((a) => a.id), nextIds: [...(shown[i + 1]?.group ?? []), ...(shown[i - 1]?.group ?? [])].map((a) => a.id) });
  };
  const goTo = (q: Question, g: Flagged[], scriptId: string) => {
    remember(g);
    void navigate({ to: "/assessments/$assessmentId/scripts/$scriptId", params: { assessmentId, scriptId }, search: { q: q.number, from: "flagged" } });
  };
  /** Everything the teacher's checks touch, fetched again so the list, the totals and the step bar all move on. */
  const refresh = (scriptIds: string[]) => {
    qc.invalidateQueries({ queryKey: ["flagged_answers", assessmentId] });
    qc.invalidateQueries({ queryKey: ["scripts", assessmentId] });
    qc.invalidateQueries({ queryKey: ["assessment_answers", assessmentId] });
    for (const id of new Set(scriptIds)) qc.invalidateQueries({ queryKey: ["script_review", id] });
  };
  const name = (id: string | null) => { const s = students.find((x) => x.id === id); return s ? `${s.first_name} ${s.last_name}` : "Unknown student"; };
  if (!flagged.length) return null;
  const decisions = groups.length;
  const count = (pick: (t: Triage) => boolean) => groups.filter((g) => pick(g.t)).length;

  async function settle(q: Question, group: Flagged[], marks: number) {
    const ref = group[0]!;
    setBusy(ref.id);
    try {
      // The group's first answer is the reference; every answer in the group, it included, takes the mark.
      await apply({ data: { referenceAnswerId: ref.id, answerIds: group.map((a) => a.id), marks, saveGuidance } });
      qc.invalidateQueries({ queryKey: ["flagged_answers", assessmentId] });
      qc.invalidateQueries({ queryKey: ["scripts", assessmentId] });
      qc.invalidateQueries({ queryKey: ["assessment_answers", assessmentId] });
      for (const a of group) qc.invalidateQueries({ queryKey: ["script_review", a.script_id] });
      setSettled({ answerId: ref.id, marks, questionId: q.id });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't apply the mark."); }
    finally { setBusy(null); }
  }

  const card = (q: Question, g: Flagged[], t: Triage, withQuestion: boolean) => (
    <div key={g[0]!.id} id={`flag-${g[0]!.id}`} className={`grid scroll-mt-20 gap-2 rounded-md bg-muted/50 p-3 text-sm transition-shadow ${highlight === g[0]!.id ? "ring-2 ring-primary" : ""}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        {withQuestion && <span className="mr-1 font-medium">{/^\d/.test(q.number) ? `Question ${q.number}` : q.number} <span className="font-normal text-muted-foreground">({q.max_marks} mark{q.max_marks === 1 ? "" : "s"})</span></span>}
        <LevelBadge label="Severity" level={t.severity} />
        <LevelBadge label="Uncertainty" level={t.uncertainty} />
        {t.types.map((x) => <span key={x} className="rounded border px-1.5 text-xs text-muted-foreground">{TYPE_LABEL[x]}</span>)}
        {t.spread > 0 && <span className="text-xs text-muted-foreground">markers {t.spread} mark{t.spread === 1 ? "" : "s"} apart</span>}
      </div>
      <p className="whitespace-pre-wrap font-mono text-xs">{g[0]!.transcription || "(blank)"}</p>
      <p className="text-xs text-muted-foreground">
        {g.length} student{g.length === 1 ? "" : "s"}: {g.map((a, i) => (
          <span key={a.id}>{i > 0 && ", "}<Link to="/assessments/$assessmentId/scripts/$scriptId" params={{ assessmentId, scriptId: a.script_id }} search={{ q: q.number, from: "flagged" }} onClick={() => remember(g)} className="underline-offset-2 hover:underline">{name(a.student_id)}</Link></span>
        ))} · {g.every((a) => a.marks == null) ? "no mark yet" : `AI gave ${[...new Set(g.map((a) => (a.marks == null ? "no mark" : String(a.marks))))].sort().join(" or ")}`} · {[...new Set(g.flatMap((a) => a.review_reasons))].join(", ")}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs">Mark for {g.length === 1 ? "this answer" : "all of these"}:</span>
        {Array.from({ length: q.max_marks + 1 }, (_, m) => (
          <Button key={m} size="sm" variant="outline" className="h-7 w-9 px-0 tabular-nums" disabled={!!busy} onClick={() => void settle(q, g, m)}>
            {busy === g[0]!.id ? <Loader2 className="h-3 w-3 animate-spin" /> : m}
          </Button>
        ))}
        <Button size="sm" variant="secondary" className="ml-auto h-7" onClick={() => goTo(q, g, g[0]!.script_id)}>
          {g.length === 1 ? "Go to this question" : `See ${name(g[0]!.student_id).split(" ")[0]}'s answer`}<ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
      {settled?.answerId === g[0]!.id && <SimilarAnswers answerId={settled.answerId} marks={settled.marks} maxMarks={q.max_marks} />}
    </div>
  );

  return (
    <details id="flagged-answers" className="mb-4 scroll-mt-20 rounded-lg border bg-card p-4" open>
      <summary className="cursor-pointer font-medium">Check flagged answers by question <span className="font-normal text-muted-foreground">· {flagged.length} flagged, {decisions} decision{decisions === 1 ? "" : "s"}</span></summary>
      <div className="mt-2 flex items-start gap-4">
        <img src={ILLUSTRATIONS.review} alt="" className="hidden h-20 w-20 shrink-0 object-contain sm:block" />
        <p className="text-sm text-muted-foreground">Answers that say the same thing are grouped: one mark settles the whole group. Go to a question to see the student's handwriting on their script, then come back here. Severity is how many marks could change; uncertainty is how sure the app is of the mark. Routine checks (extended answers, diagrams) are usually fine.</p>
      </div>
      <AcceptAll assessmentId={assessmentId} answers={shown.flatMap((x) => x.group)} filtered={shown.length < groups.length} disabled={!!busy} onDone={(ids) => refresh(ids)} scriptOf={(id) => flagged.find((a) => a.id === id)?.script_id} />
      <label className="mt-2 flex items-center gap-2 text-sm"><Checkbox checked={saveGuidance} onCheckedChange={(v) => setSaveGuidance(v === true)} />Save each decision to the mark scheme guidance, so future marking agrees</label>
      <div className="mt-3 grid gap-2 rounded-md border p-3 text-sm">
        <ChipRow label="Type" options={(["reading", "marking", "routine"] as ReviewType[]).map((x) => [x, `${TYPE_LABEL[x]} (${count((t) => t.types.includes(x))})`])} value={filter.types} onChange={(types) => setFilter({ ...filter, types })} />
        <ChipRow label="Severity" options={(["high", "medium", "low"] as Level[]).map((x) => [x, `${LEVEL_LABEL[x]} (${count((t) => t.severity === x)})`])} value={filter.severities} onChange={(severities) => setFilter({ ...filter, severities })} />
        <ChipRow label="Uncertainty" options={(["high", "medium", "low"] as Level[]).map((x) => [x, `${LEVEL_LABEL[x]} (${count((t) => t.uncertainty === x)})`])} value={filter.uncertainties} onChange={(uncertainties) => setFilter({ ...filter, uncertainties })} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 text-xs font-medium text-muted-foreground">Sort by</span>
          <Select value={sort} onValueChange={(v) => setSort(v as ReviewSort)}>
            <SelectTrigger className="h-8 w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="severity">Most marks at stake first</SelectItem>
              <SelectItem value="uncertainty">Least certain first</SelectItem>
              <SelectItem value="students">Most students first</SelectItem>
              <SelectItem value="paper">Paper order</SelectItem>
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">Showing {shown.length} of {groups.length}</span>
          {shown.length < groups.length && <Button size="sm" variant="ghost" className="h-7" onClick={() => setFilter(ALL_FILTER)}>Show all</Button>}
        </div>
      </div>
      <div className="mt-3 grid gap-4">
        {sort === "paper"
          ? byQuestion.map(({ q, items }) => (
            <div key={q.id} className="grid gap-2 border-t pt-3">
              <h3 className="font-medium">{/^\d/.test(q.number) ? `Question ${q.number}` : q.number} <span className="font-normal text-muted-foreground">({q.max_marks} mark{q.max_marks === 1 ? "" : "s"})</span></h3>
              {items.map((x) => card(x.q, x.group, x.t, false))}
            </div>
          ))
          : <div className="grid gap-2">{shown.map((x) => card(x.q, x.group, x.t, true))}</div>}
        {!shown.length && <p className="text-sm text-muted-foreground">Nothing matches these filters.</p>}
      </div>
    </details>
  );
}

/**
 * "I'm happy": accepts every answer in the list as the AI marked and read it, so they all clear and the assessment
 * moves on to Give feedback. It takes two clicks: the first turns the button into "Click again to accept", which goes
 * back by itself after a few seconds, so a stray click accepts nothing. The toast that follows has Undo.
 */
function AcceptAll({ assessmentId, answers, filtered, disabled, onDone, scriptOf }: { assessmentId: string; answers: Flagged[]; filtered: boolean; disabled: boolean; onDone: (scriptIds: string[]) => void; scriptOf: (answerId: string) => string | undefined }) {
  const accept = useServerFn(acceptFlaggedAnswers);
  const [armed, setArmed] = useState(false);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  const markable = answers.filter((a) => a.marks != null).length;
  const unmarked = answers.length - markable;
  if (!answers.length) return null;
  const n = (k: number) => `${k} answer${k === 1 ? "" : "s"}`;

  async function run() {
    setArmed(false);
    setWorking(true);
    try {
      const ids = answers.map((a) => a.id);
      const r = await accept({ data: { assessmentId, answerIds: ids } });
      onDone(ids.map(scriptOf).filter((x): x is string => !!x));
      const left = r.skipped ? ` ${n(r.skipped)} the AI gave no mark ${r.skipped === 1 ? "is" : "are"} still flagged for you.` : "";
      toast.success(`Accepted ${n(r.accepted)} as the AI marked ${r.accepted === 1 ? "it" : "them"}.${left}`, {
        duration: 10000,
        action: r.acceptedIds.length ? {
          label: "Undo",
          onClick: () => void accept({ data: { assessmentId, answerIds: r.acceptedIds, undo: true } })
            .then(() => { onDone(r.acceptedIds.map(scriptOf).filter((x): x is string => !!x)); toast.success("Undone: those answers are flagged again."); })
            .catch(() => toast.error("Couldn't undo.")),
        } : undefined,
      });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't accept the answers."); }
    finally { setWorking(false); }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3 text-sm">
      <div className="grid gap-0.5">
        <span className="font-medium">Happy with the rest?</span>
        <span className="text-xs text-muted-foreground">
          Accept {filtered ? `the ${n(answers.length)} shown` : `all ${n(answers.length)}`} with the AI's mark and reading as they are, and they all clear.
          {unmarked > 0 && ` ${n(unmarked)} the AI gave no mark will stay for you to check.`}
        </span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        {armed && <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>}
        <Button size="sm" variant={armed ? "default" : "outline"} disabled={disabled || working || markable === 0} onClick={() => (armed ? void run() : setArmed(true))}>
          {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {armed ? `Click again to accept ${n(markable)}` : "I'm happy: accept all"}
        </Button>
      </div>
    </div>
  );
}

const LEVEL_STYLE: Record<Level, string> = { high: "bg-[#ffc7ce] text-[#9c0006]", medium: "bg-[#ffeb9c] text-[#9c5700]", low: "bg-[#c6efce] text-[#006100]" };

function LevelBadge({ label, level }: { label: string; level: Level }) {
  return <span className={`rounded px-1.5 text-xs ${LEVEL_STYLE[level]}`}>{label}: {LEVEL_LABEL[level]}</span>;
}

/** A row of on/off chips; at least one stays on. */
function ChipRow<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-24 text-xs font-medium text-muted-foreground">{label}</span>
      {options.map(([key, text]) => {
        const on = value.includes(key);
        return (
          <button key={key} type="button" aria-pressed={on} onClick={() => { const next = on ? value.filter((v) => v !== key) : [...value, key]; if (next.length) onChange(next); }}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground"}`}>{text}</button>
        );
      })}
    </div>
  );
}

const FILTER_KEY = "test-marking:flag-filter";
/** The filter is remembered in this browser, so it is as the teacher left it next time. */
function useStoredFilter(): [ReviewFilter, (f: ReviewFilter) => void] {
  const [filter, setFilter] = useState<ReviewFilter>(ALL_FILTER);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null") as Partial<ReviewFilter> | null;
      if (saved?.types?.length && saved.severities?.length && saved.uncertainties?.length) setFilter({ types: saved.types, severities: saved.severities, uncertainties: saved.uncertainties });
    } catch { /* Storage blocked: start with everything shown. */ }
  }, []);
  return [filter, (f) => { setFilter(f); try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* not saved */ } }];
}

const RETURN_KEY = (assessmentId: string) => `test-marking:flag-return:${assessmentId}`;
interface FlagReturn { ids: string[]; nextIds: string[] }
function saveReturn(assessmentId: string, r: FlagReturn) {
  try { sessionStorage.setItem(RETURN_KEY(assessmentId), JSON.stringify(r)); } catch { /* back goes to the top of the list */ }
}
function readReturn(assessmentId: string): FlagReturn | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(RETURN_KEY(assessmentId)) ?? "null") as FlagReturn | null;
    return r && Array.isArray(r.ids) && Array.isArray(r.nextIds) ? r : null;
  } catch { return null; }
}
