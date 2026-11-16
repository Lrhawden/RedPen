import { pct, share } from "@/lib/concise";
import { beliefText, type ExaminerReport as Report } from "@/lib/examiner-report";

const ragClass = (p: number) => (p < 40 ? "bg-[#ffc7ce] text-[#9c0006]" : p < 70 ? "bg-[#ffeb9c] text-[#9c5700]" : "bg-[#c6efce] text-[#006100]");

/** The report as the teacher reads it on screen: where to start, what students think, then every question. */
export function PriorityReport({ report }: { report: Report }) {
  const max = report.questions.reduce((n, q) => n + q.max_marks, 0);
  const mean = report.questions.reduce((n, q) => n + (q.stats.mean_pct / 100) * q.max_marks, 0);
  const lost = report.marks_lost ?? 0, inTop = report.priority_marks_lost ?? 0;
  const of = (n: number) => share(n, report.scripts);
  return (
    <article className="grid gap-5 text-sm leading-relaxed">
      <p className="text-xs text-muted-foreground">{report.scripts} marked script{report.scripts === 1 ? "" : "s"} · written {new Date(report.written_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p>
      <div className="flex flex-wrap gap-2">
        <Figure label="Class mean" value={`${pct(mean, max)}%`} />
        <Figure label="Marks lost in all" value={String(lost)} />
        {report.priorities!.length > 0 && <Figure label={`Lost on the ${report.priorities!.length === 1 ? "priority" : `${report.priorities!.length} priorities`} below`} value={`${inTop} of ${lost} (${pct(inTop, lost)}%)`} />}
      </div>
      {report.overview && <p className="text-base">{report.overview}</p>}

      {report.priorities!.length > 0 && (
        <section className="grid gap-3">
          <h3 className="text-base font-medium">Where to start: the biggest gains</h3>
          {report.priorities!.map((p, i) => (
            <div key={p.title} className="overflow-hidden rounded-md border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted px-3 py-2">
                <span className="font-medium">{i + 1}. {p.title}</span>
                <span className="text-xs text-muted-foreground">Questions {p.questions.join(", ")} · {of(p.students)} students lost marks · {p.marks_lost} marks lost</span>
              </div>
              <dl className="grid gap-2 p-3 sm:grid-cols-[9rem_1fr]">
                <dt className="font-medium">What they think</dt><dd>{p.misconception}</dd>
                <dt className="font-medium">{p.minutes ? `Do this (${p.minutes} min)` : "Do this"}</dt><dd>{p.action}</dd>
                {p.check_question && <><dt className="font-medium">Then check</dt><dd>{p.check_question}{p.check_answer && <span className="block text-muted-foreground">Answer: {p.check_answer}</span>}</dd></>}
              </dl>
            </div>
          ))}
        </section>
      )}

      {report.misconceptions!.length > 0 && (
        <section className="grid gap-2">
          <h3 className="text-base font-medium">Misconceptions</h3>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead><tr className="border-b bg-muted text-left"><th className="px-3 py-1.5 font-medium">Students think</th><th className="px-3 py-1.5 font-medium">The right idea</th><th className="px-3 py-1.5 font-medium">Questions</th><th className="px-3 py-1.5 text-right font-medium">Students</th><th className="px-3 py-1.5 font-medium">Typical answer</th></tr></thead>
              <tbody>{report.misconceptions!.map((m) => (
                <tr key={m.belief} className="border-b align-top last:border-0">
                  <td className="px-3 py-1.5">{beliefText(m.belief)}</td><td className="px-3 py-1.5">{m.correct}</td><td className="px-3 py-1.5">{m.questions.join(", ")}</td><td className="px-3 py-1.5 text-right tabular-nums">{of(m.students)}</td><td className="px-3 py-1.5 italic text-muted-foreground">{m.example && `“${m.example}”`}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </section>
      )}

      {(report.exam_technique!.length > 0 || report.secure!.length > 0) && (
        <section className="grid gap-2 sm:grid-cols-2">
          {report.exam_technique!.length > 0 && <div><h3 className="mb-1 font-medium">Exam technique</h3><ul className="list-disc space-y-1 pl-5">{report.exam_technique!.map((x) => <li key={x}>{x}</li>)}</ul></div>}
          {report.secure!.length > 0 && <div><h3 className="mb-1 font-medium">Secure: no need to reteach</h3><p>{report.secure!.join(", ")}</p></div>}
        </section>
      )}

      <details className="rounded-md border">
        <summary className="cursor-pointer px-3 py-2 font-medium">Question by question</summary>
        <div className="overflow-x-auto border-t">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead><tr className="border-b bg-muted text-left"><th className="px-3 py-1.5 font-medium">Q</th><th className="px-3 py-1.5 font-medium">Topic</th><th className="px-3 py-1.5 text-right font-medium">Mean</th><th className="px-3 py-1.5 text-right font-medium">Full marks</th><th className="px-3 py-1.5 font-medium">Main reason marks were lost</th><th className="px-3 py-1.5 font-medium">What to do</th></tr></thead>
            <tbody>{report.questions.map((q) => (
              <tr key={q.number} className="border-b align-top last:border-0">
                <td className="px-3 py-1.5 font-medium">{q.number}</td><td className="px-3 py-1.5">{q.topic ?? ""}</td>
                <td className="px-3 py-1.5 text-right"><span className={`rounded px-1.5 tabular-nums ${ragClass(q.stats.mean_pct)}`}>{q.stats.mean_pct}%</span></td>
                <td className="px-3 py-1.5 text-right tabular-nums">{share(Math.round((q.stats.full_pct / 100) * q.stats.answered), q.stats.answered)}</td>
                <td className="px-3 py-1.5">{q.errors}</td><td className="px-3 py-1.5">{q.teaching}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return <div className="rounded-md border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{label}</div><div className="font-display text-xl tabular-nums">{value}</div></div>;
}
