import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ClipboardCheck, FileText, Gauge, MessageSquareText, Printer, ScanLine, ShieldCheck, UserCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";

const DESCRIPTION = "Add a test, its mark scheme and your class list. Print a paper for every student, scan the pile once they have sat it, and get back marks, feedback for each student and a report for the teacher.";

export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Test-Marking — your class's tests, marked and fed back" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Test-Marking — your class's tests, marked and fed back" },
      { property: "og:description", content: DESCRIPTION },
    ],
  }),
  component: Landing,
});

/** The whole product in six steps: what the teacher does, and what comes back. */
const STEPS: { icon: typeof FileText; title: string; text: string }[] = [
  { icon: FileText, title: "Add a test", text: "Upload the question paper as a PDF. Exam board papers and your own tests both work." },
  { icon: ClipboardCheck, title: "Add the mark scheme", text: "Upload the mark scheme. It becomes an answer key you check and approve before anything is marked." },
  { icon: Users, title: "Add your class list", text: "Paste in the names. Each student gets a short code, so their name never needs to go on the paper." },
  { icon: Printer, title: "Print personalised papers", text: "One file for the print room: every student's paper carries their own QR code on each page." },
  { icon: ScanLine, title: "Do the test, scan the pile", text: "Students sit the test as normal. Scan the whole stack in any order and the pages sort themselves." },
  { icon: MessageSquareText, title: "Feedback for students and teacher", text: "Each student gets a one-page sheet with three things to fix. You get a class report and what to teach next." },
];

function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
      </header>

      <main>
        {/* The promise in one line, and the six steps straight under it, so the page is understood at a glance. */}
        <section className="mx-auto max-w-6xl px-4 pb-8 pt-6 sm:px-6 md:pt-10">
          <p className="text-sm font-medium uppercase tracking-wide text-mark">GCSE science · marking and feedback</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl font-medium leading-[1.08] sm:text-5xl md:text-[3.5rem]">
            Set the test. Scan the pile. Get it back <span className="text-mark italic">marked</span>, with feedback.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-muted-foreground">
            Test-Marking reads your students' handwriting, marks every answer against your mark scheme, and writes feedback for each student and a report for you. Anything it is unsure of is flagged for you to check.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button asChild size="lg"><Link to="/auth">Sign in</Link></Button>
            <Button asChild size="lg" variant="outline"><a href="#how">How it works</a></Button>
            <span className="text-sm text-muted-foreground">Private preview: by invitation.</span>
          </div>
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-6 px-4 pb-16 sm:px-6">
          <h2 className="font-display text-2xl font-medium sm:text-3xl">How it works</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative flex gap-4 rounded-lg border bg-card p-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary font-display text-lg font-semibold text-primary-foreground">{i + 1}</span>
                <div>
                  <h3 className="flex items-center gap-2 font-medium"><s.icon className="h-4 w-4 text-mark" aria-hidden />{s.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-y bg-card/60">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="font-display text-2xl font-medium sm:text-3xl">What comes back</h2>
            <p className="mt-2 max-w-2xl text-muted-foreground">Short documents people act on, not ten pages per student.</p>
            <div className="mt-8 grid gap-6 lg:grid-cols-2">
              <Preview title="For each student" caption="One side of marks by topic and three things to fix, with a “Try it again” side: short explained questions that lead into a second go at a real question from the test.">
                <StudentSheet />
              </Preview>
              <Preview title="For the teacher" caption="The whole class on one grid, the questions to go over and who lost marks on them, and what to teach next.">
                <ClassGrid />
              </Preview>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="font-display text-2xl font-medium sm:text-3xl">For heads of department and schools</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <Point icon={ShieldCheck} title="Students stay anonymous to the AI">
              Names, class lists and codes are never sent to the AI. Papers carry a short code instead of a name, and anything written outside the answer boxes on the front page is whited out first. Scans are deleted automatically, after 90 days by default.
            </Point>
            <Point icon={UserCheck} title="The teacher stays in charge">
              Every mark can be changed, and the teacher's mark always wins. Unclear handwriting and borderline answers are flagged for review, and one decision can be applied to every student who wrote the same thing.
            </Point>
            <Point icon={ClipboardCheck} title="Marked like your department marks">
              Answer keys are checked by the teacher before marking. On a Year 10 class hand-marked by a teacher, 86% of answers were given the teacher's exact mark, and students' totals were within 1.5 marks on average.
            </Point>
            <Point icon={Gauge} title="Cost you can see">
              Pence per script, worked out from the AI's published prices, and a monthly spending limit checked before every marking request.
            </Point>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            Read exactly what is processed and why on the <Link to="/privacy" className="underline underline-offset-4">privacy page</Link>, which includes a data protection summary for your school.
          </p>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <div className="flex flex-col items-start gap-4 rounded-lg bg-primary p-8 text-primary-foreground sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-2xl font-medium">Ready to mark your next test?</p>
              <p className="mt-1 text-primary-foreground/80">Test-Marking is in private preview. Sign in with your invited account.</p>
            </div>
            <Button asChild size="lg" variant="secondary"><Link to="/auth">Sign in</Link></Button>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-8 text-sm text-muted-foreground sm:px-6"><Link to="/privacy" className="underline underline-offset-4">Privacy</Link></footer>
    </div>
  );
}

function Preview({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <figure className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg border bg-white p-4 shadow-sm" aria-hidden>{children}</div>
      <figcaption><span className="font-medium">{title}.</span> <span className="text-muted-foreground">{caption}</span></figcaption>
    </figure>
  );
}

function Point({ icon: Icon, title, children }: { icon: typeof FileText; title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-5">
      <h3 className="flex items-center gap-2 font-medium"><Icon className="h-5 w-5 text-mark" aria-hidden />{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

/* Small likenesses of the two downloads, drawn as the spreadsheet-style tables they are. Sample data only. */
const RAG = { red: "bg-[#ffc7ce] text-[#9c0006]", amber: "bg-[#ffeb9c] text-[#9c5700]", green: "bg-[#c6efce] text-[#006100]" } as const;
const cell = "border border-neutral-400 px-1.5 py-0.5";
const head = `${cell} bg-neutral-300 font-semibold`;

function StudentSheet() {
  const topics: [string, string, string, keyof typeof RAG][] = [["Energy", "6/8", "75%", "green"], ["Forces", "4/11", "36%", "red"], ["Required practicals", "3/6", "50%", "amber"]];
  const fixes: [string, string, string][] = [["2(e)", "1/3", "Say the cat's weight is smaller on the Moon, and link it to the weaker gravitational field strength."], ["3(a)", "0/2", "Weight is the variable you change. Give the height of the ramp instead."], ["7", "1/6", "Explain that the brakes give the car a backwards resultant force."]];
  return (
    <div className="font-sans text-[11px] leading-tight text-neutral-900">
      <div className="flex items-baseline justify-between"><span className="text-base font-bold">Amelia Jones</span><span className="text-base font-bold">13 / 25</span></div>
      <div className="mb-2 text-neutral-600">10X, Forces test</div>
      <table className="mb-2 w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Topic</th><th className={`${head} text-right`}>Score</th><th className={`${head} text-right`}>You %</th></tr></thead>
        <tbody>{topics.map(([t, s, p, r]) => <tr key={t}><td className={cell}>{t}</td><td className={`${cell} text-right`}>{s}</td><td className={`${cell} text-right ${RAG[r]}`}>{p}</td></tr>)}</tbody>
      </table>
      <div className="mb-1 font-bold">Three to fix</div>
      <table className="w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Q</th><th className={`${head} text-right`}>Mark</th><th className={`${head} text-left`}>What to do</th></tr></thead>
        <tbody>{fixes.map(([q, m, t]) => <tr key={q}><td className={`${cell} font-bold`}>{q}</td><td className={`${cell} text-right`}>{m}</td><td className={cell}>{t}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function ClassGrid() {
  const qs = ["1", "2(a)", "2(e)", "3(a)", "4", "5", "6", "7"];
  const max = [2, 1, 3, 2, 1, 2, 3, 6];
  const rows: [string, number[]][] = [
    ["Amelia Jones", [2, 1, 1, 0, 1, 2, 2, 1]],
    ["Ben Smith", [2, 1, 3, 2, 1, 2, 3, 6]],
    ["Chloe Patel", [1, 0, 2, 1, 1, 1, 3, 4]],
    ["Daniel Okafor", [2, 1, 3, 0, 0, 2, 1, 2]],
    ["Ella Murphy", [0, 1, 2, 2, 1, 1, 2, 3]],
  ];
  return (
    <div className="font-sans text-[11px] leading-tight text-neutral-900">
      <div className="mb-2 text-base font-bold">10X, Forces test <span className="font-normal text-neutral-600">· Class report</span></div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead><tr><th className={`${head} text-left`}>Question</th>{qs.map((q) => <th key={q} className={`${head} text-center`}>{q}</th>)}<th className={`${head} text-right`}>Total</th></tr></thead>
          <tbody>
            {rows.map(([n, ms]) => (
              <tr key={n}><td className={`${cell} whitespace-nowrap`}>{n}</td>
                {ms.map((m, i) => <td key={i} className={`${cell} text-center ${m >= max[i]! ? "" : m === 0 ? RAG.red : RAG.amber}`}>{m}</td>)}
                <td className={`${cell} text-right font-bold`}>{ms.reduce((a, b) => a + b, 0)}/20</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 font-bold">Questions to go over</div>
      <table className="w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Q</th><th className={`${head} text-left`}>What went wrong</th><th className={`${head} text-left`}>Teach</th></tr></thead>
        <tbody>
          <tr><td className={`${cell} font-bold`}>3(a)</td><td className={cell}>Named the variable they change as a control variable.</td><td className={cell}>Sort variables into change, measure, keep the same.</td></tr>
          <tr><td className={`${cell} font-bold`}>7</td><td className={cell}>Described the shopping moving, not the forces.</td><td className={cell}>Resultant force on the car; none on the shopping.</td></tr>
        </tbody>
      </table>
    </div>
  );
}
