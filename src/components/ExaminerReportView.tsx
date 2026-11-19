import type { ReactNode } from "react";
import { CheckCircle2, ChevronDown, Clock, Lightbulb, ListChecks, Quote, ShieldCheck, Target, Users, XCircle } from "lucide-react";
import { pct, share } from "@/lib/concise";
import { beliefText, type ExaminerReport as Report } from "@/lib/examiner-report";

/** The pale red, amber and green of the downloads, for a percentage. */
const ragClass = (p: number) => (p < 40 ? "bg-[#ffc7ce] text-[#9c0006]" : p < 70 ? "bg-[#ffeb9c] text-[#9c5700]" : "bg-[#c6efce] text-[#006100]");
const ragBar = (p: number) => (p < 40 ? "bg-[#e0566a]" : p < 70 ? "bg-[#e3b23c]" : "bg-[#4a9a5b]");

/**
 * The report as the teacher reads it on screen, in the order they act on it: the headline figures and
 * summary, where to start (the priorities), what students think (the misconceptions), technique and what
 * is secure, then every question, folded away.
 */
export function PriorityReport({ report }: { report: Report }) {
  const max = report.questions.reduce((n, q) => n + q.max_marks, 0);
  const mean = report.questions.reduce((n, q) => n + (q.stats.mean_pct / 100) * q.max_marks, 0);
  const meanPct = pct(mean, max);
  const lost = report.marks_lost ?? 0, inTop = report.priority_marks_lost ?? 0;
  const priorities = report.priorities ?? [], misconceptions = report.misconceptions ?? [];
  const technique = report.exam_technique ?? [], secure = report.secure ?? [];
  const of = (n: number) => share(n, report.scripts);

  return (
    <article className="grid gap-10 text-sm leading-relaxed">
      <div className="grid gap-5">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          {report.scripts} marked script{report.scripts === 1 ? "" : "s"} · written {new Date(report.written_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Class mean" value={`${meanPct}%`}><Bar pct={meanPct} className={ragBar(meanPct)} /></Stat>
          <Stat label="Marks lost in all" value={String(lost)} sub={`across ${report.questions.length} question${report.questions.length === 1 ? "" : "s"}`} />
          {priorities.length > 0 && (
            <Stat label={`Lost on the ${priorities.length === 1 ? "priority" : `${priorities.length} priorities`}`} value={`${pct(inTop, lost)}%`} sub={`${inTop} of ${lost} marks: fix these first`}>
              <Bar pct={pct(inTop, lost)} className="bg-mark" />
            </Stat>
          )}
        </div>
        {report.overview && <p className="max-w-3xl font-display text-lg leading-relaxed sm:text-xl">{report.overview}</p>}
      </div>

      {priorities.length > 0 && (
        <Section icon={Target} title="Where to start" sub="The biggest gains for the least lesson time, most marks first.">
          <ol className="grid gap-4">
            {priorities.map((p, i) => (
              <li key={p.title} className="overflow-hidden rounded-xl border bg-card shadow-sm">
                <div className="flex flex-wrap items-start gap-4 p-5 pb-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary font-display text-lg text-primary-foreground">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display text-lg font-medium leading-snug">{p.title}</h4>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {p.questions.map((q) => <Pill key={q}>Q{q}</Pill>)}
                      <Pill icon={Users}>{of(p.students)} lost marks</Pill>
                      <Pill strong>{p.marks_lost} marks lost</Pill>
                    </div>
                  </div>
                </div>
                <div className="grid gap-3 px-5 pb-5 md:grid-cols-2">
                  <div className="rounded-lg bg-mark-soft/60 p-4">
                    <Label icon={Quote}>What they think</Label>
                    <p className="mt-1">{p.misconception}</p>
                  </div>
                  <div className="rounded-lg bg-primary/5 p-4 ring-1 ring-primary/10">
                    <div className="flex items-center justify-between gap-2">
                      <Label icon={Lightbulb}>Do this</Label>
                      {p.minutes && <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground"><Clock className="h-3 w-3" aria-hidden />{p.minutes} min</span>}
                    </div>
                    <p className="mt-1">{p.action}</p>
                  </div>
                </div>
                {p.check_question && (
                  <details className="group border-t bg-muted/40 px-5 py-3">
                    <summary className="flex cursor-pointer list-none items-start gap-2">
                      <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                      <span className="flex-1"><span className="font-medium">Then check: </span>{p.check_question}</span>
                      {p.check_answer && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">Answer<ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden /></span>}
                    </summary>
                    {p.check_answer && <p className="ml-6 mt-2 text-muted-foreground">{p.check_answer}</p>}
                  </details>
                )}
              </li>
            ))}
          </ol>
        </Section>
      )}

      {misconceptions.length > 0 && (
        <Section icon={Quote} title="What students think" sub="The ideas behind the lost marks, with how many students hold them.">
          <div className="grid gap-4 lg:grid-cols-2">
            {misconceptions.map((m) => (
              <div key={m.belief} className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
                <div className="grid flex-1 sm:grid-cols-2">
                  <div className="bg-[#fdecee] p-4">
                    <Label icon={XCircle} tone="text-[#9c0006]">Students think</Label>
                    <p className="mt-1">{beliefText(m.belief)}</p>
                  </div>
                  <div className="bg-[#eaf6ec] p-4">
                    <Label icon={CheckCircle2} tone="text-[#006100]">The right idea</Label>
                    <p className="mt-1">{m.correct}</p>
                  </div>
                </div>
                <div className="grid gap-2 border-t px-4 py-3">
                  <div className="flex flex-wrap gap-2 text-xs">
                    {m.questions.map((q) => <Pill key={q}>Q{q}</Pill>)}
                    <Pill icon={Users}>{of(m.students)}</Pill>
                  </div>
                  {m.example && <p className="italic text-muted-foreground">“{m.example}”</p>}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {(technique.length > 0 || secure.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {technique.length > 0 && (
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <Heading icon={Lightbulb} title="Exam technique" />
              <ol className="mt-3 grid gap-2">
                {technique.map((x, i) => (
                  <li key={x} className="flex gap-3"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium">{i + 1}</span><span>{x}</span></li>
                ))}
              </ol>
            </div>
          )}
          {secure.length > 0 && (
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <Heading icon={ShieldCheck} title="Secure: no need to reteach" />
              <div className="mt-3 flex flex-wrap gap-2">{secure.map((q) => <span key={q} className="rounded-full bg-[#c6efce] px-3 py-1 text-xs font-medium text-[#006100]">Q{q}</span>)}</div>
            </div>
          )}
        </div>
      )}

      <details className="group rounded-xl border bg-card shadow-sm">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-5">
          <ListChecks className="h-5 w-5 text-primary" aria-hidden />
          <span className="flex-1"><span className="font-display text-lg font-medium">Question by question</span><span className="ml-2 text-muted-foreground">{report.questions.length} questions</span></span>
          <ChevronDown className="h-5 w-5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="overflow-x-auto border-t">
          <table className="w-full min-w-[46rem] border-collapse text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-5 py-3 font-medium">Question</th><th className="px-3 py-3 font-medium">Class mean</th><th className="px-3 py-3 text-right font-medium">Full marks</th><th className="px-3 py-3 font-medium">Main reason marks were lost</th><th className="px-5 py-3 font-medium">What to do</th></tr></thead>
            <tbody>{report.questions.map((q) => (
              <tr key={q.number} className="border-t align-top">
                <td className="px-5 py-3"><div className="font-medium">Q{q.number}</div><div className="text-xs text-muted-foreground">{[q.topic, `${q.max_marks} mark${q.max_marks === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</div></td>
                <td className="w-40 px-3 py-3">
                  <div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${ragBar(q.stats.mean_pct)}`} style={{ width: `${q.stats.mean_pct}%` }} /></div><span className={`rounded px-1.5 text-xs tabular-nums ${ragClass(q.stats.mean_pct)}`}>{q.stats.mean_pct}%</span></div>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{share(Math.round((q.stats.full_pct / 100) * q.stats.answered), q.stats.answered)}</td>
                <td className="px-3 py-3">{q.errors}</td>
                <td className="px-5 py-3 text-muted-foreground">{q.teaching}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

function Section({ icon, title, sub, children }: { icon: typeof Target; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <div>
        <Heading icon={icon} title={title} large />
        <p className="ml-9 mt-0.5 text-muted-foreground">{sub}</p>
      </div>
      {children}
    </section>
  );
}

function Heading({ icon: Icon, title, large }: { icon: typeof Target; title: string; large?: boolean }) {
  return (
    <h3 className={`flex items-center gap-3 font-display font-medium ${large ? "text-2xl" : "text-lg"}`}>
      <span className={`grid shrink-0 place-items-center rounded-full bg-primary/10 text-primary ${large ? "h-7 w-7" : "h-6 w-6"}`}><Icon className={large ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden /></span>
      {title}
    </h3>
  );
}

function Label({ icon: Icon, tone = "text-foreground", children }: { icon: typeof Target; tone?: string; children: ReactNode }) {
  return <p className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${tone}`}><Icon className="h-3.5 w-3.5" aria-hidden />{children}</p>;
}

function Pill({ icon: Icon, strong, children }: { icon?: typeof Target; strong?: boolean; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${strong ? "bg-mark/10 font-medium text-mark" : "bg-muted text-foreground"}`}>{Icon && <Icon className="h-3 w-3" aria-hidden />}{children}</span>;
}

function Stat({ label, value, sub, children }: { label: string; value: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 font-display text-3xl tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

function Bar({ pct: p, className }: { pct: number; className: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${className}`} style={{ width: `${Math.max(0, Math.min(100, p))}%` }} /></div>;
}
