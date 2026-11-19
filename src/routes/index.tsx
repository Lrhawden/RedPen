import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { BookOpenCheck, ChevronRight, Gauge, MessageSquareText, RefreshCw, ShieldCheck, Target, TrendingUp, UserCheck } from "lucide-react";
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
      { title: "Test-Marking — set the test, scan the pile, get it back marked" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Test-Marking — set the test, scan the pile, get it back marked" },
      { property: "og:description", content: DESCRIPTION },
    ],
  }),
  component: Landing,
});

/** The six steps, told in pictures (made in Canva, public/landing) with a few words each. */
const STEPS = [
  { img: "/landing/step-1.webp", label: "Add a test" },
  { img: "/landing/step-2.webp", label: "Add the mark scheme" },
  { img: "/landing/step-3.webp", label: "Add your class list" },
  { img: "/landing/step-4.webp", label: "Print personalised papers" },
  { img: "/landing/step-5.webp", label: "Do the test, scan the pile" },
  { img: "/landing/step-6.webp", label: "Feedback for students and teacher" },
];

const FOR_SCHOOLS = [
  { icon: ShieldCheck, title: "Anonymous to the AI", text: "No student names are ever sent." },
  { icon: UserCheck, title: "Teacher in charge", text: "Every mark can be changed." },
  { icon: Target, title: "Checked against a teacher", text: "86% of answers given the teacher's exact mark." },
  { icon: Gauge, title: "Pence per script", text: "With a monthly spending limit." },
];

function Landing() {
  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-10 pt-4 sm:px-6 md:grid-cols-[1.15fr_1fr] md:pt-8">
          <div>
            <h1 className="font-display text-5xl font-medium leading-[1.05] sm:text-6xl">
              Set the test.<br />Scan the pile.<br />Get it back <span className="text-mark italic">marked.</span>
            </h1>
            <p className="mt-5 max-w-lg text-lg text-muted-foreground">
              Then <span className="font-medium text-foreground">detailed feedback</span> that shows every student what to fix, and every teacher what to teach next.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg"><Link to="/auth">Sign in</Link></Button>
              <Button asChild size="lg" variant="outline"><a href="#how">How it works <ChevronRight className="h-4 w-4" /></a></Button>
            </div>
          </div>
          <img src="/landing/step-6.webp" alt="A student holding a marked test beside a teacher reading a class report" className="mx-auto hidden w-full max-w-md rounded-3xl md:block" />
        </section>

        <section id="how" className="mx-auto max-w-6xl scroll-mt-6 px-4 pb-16 sm:px-6">
          <ol className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
            {STEPS.map((s, i) => (
              <li key={s.label} className="relative flex flex-col items-center text-center">
                <span className={`z-10 -mb-4 grid h-9 w-9 place-items-center rounded-full font-semibold text-primary-foreground shadow ${i === STEPS.length - 1 ? "bg-mark" : "bg-primary"}`}>{i + 1}</span>
                <div className={`w-full overflow-hidden rounded-2xl border bg-card shadow-sm ${i === STEPS.length - 1 ? "ring-2 ring-mark ring-offset-2 ring-offset-background" : ""}`}>
                  <img src={s.img} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                </div>
                <p className={`mt-3 text-sm font-medium leading-snug ${i === STEPS.length - 1 ? "text-mark" : ""}`}>{s.label}</p>
                {i < STEPS.length - 1 && <ChevronRight className="absolute -right-4 top-[45%] hidden h-5 w-5 text-muted-foreground lg:block" aria-hidden />}
              </li>
            ))}
          </ol>
        </section>

        <FeedbackSection />

        <section className="border-t bg-card/60">
          <div className="mx-auto grid max-w-6xl gap-4 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
            {FOR_SCHOOLS.map((p) => (
              <div key={p.title} className="flex flex-col items-center gap-2 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/10"><p.icon className="h-6 w-6 text-primary" aria-hidden /></span>
                <p className="font-medium">{p.title}</p>
                <p className="text-sm text-muted-foreground">{p.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl justify-between px-4 py-8 text-sm text-muted-foreground sm:px-6">
        <span>Private preview, by invitation.</span>
        <Link to="/privacy" className="underline underline-offset-4">Privacy</Link>
      </footer>
    </div>
  );
}

/* Feedback is what the product is for, so it gets the most room: the learning loop, then what each student and each teacher actually receives, drawn as small copies of the real downloads (sample data). */
const LOOP = [
  { icon: BookOpenCheck, label: "Sit the test" },
  { icon: MessageSquareText, label: "Feedback on every gap" },
  { icon: RefreshCw, label: "Practise and try again" },
  { icon: TrendingUp, label: "Close the gap" },
];

function FeedbackSection() {
  return (
    <section id="feedback" className="bg-primary text-primary-foreground">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <p className="text-sm font-medium uppercase tracking-wide text-mark-soft">The point of marking</p>
        <h2 className="mt-2 max-w-3xl font-display text-4xl font-medium leading-tight sm:text-5xl">Feedback that improves learning, and results.</h2>

        <ol className="mt-10 grid grid-cols-2 gap-6 sm:grid-cols-4">
          {LOOP.map((l, i) => (
            <li key={l.label} className="relative flex flex-col items-center gap-3 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-primary-foreground/10 ring-1 ring-primary-foreground/25"><l.icon className="h-8 w-8" aria-hidden /></span>
              <span className="font-medium">{l.label}</span>
              {i < LOOP.length - 1 && <ChevronRight className="absolute -right-5 top-5 hidden h-6 w-6 text-primary-foreground/50 sm:block" aria-hidden />}
            </li>
          ))}
        </ol>

        <div className="mt-14 grid gap-8 lg:grid-cols-2">
          <Panel title="Every student" points={["Marks by topic and skill", "Three things to fix", "Explained practice questions", "A second go at the real question", "Support for lower sets"]}>
            <div className="grid gap-3 sm:grid-cols-2">
              <StudentSheet />
              <TryAgainSheet />
            </div>
          </Panel>
          <Panel title="Every teacher" points={["Whole-class heat map", "Questions to go over", "Misconceptions, with typical answers", "What to teach next, and how long it takes"]}>
            <ClassGrid />
          </Panel>
        </div>
      </div>
    </section>
  );
}

function Panel({ title, points, children }: { title: string; points: string[]; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <h3 className="font-display text-2xl font-medium">{title}</h3>
      <div className="rounded-2xl bg-white p-4 shadow-xl" aria-hidden>{children}</div>
      <ul className="flex flex-wrap gap-2">
        {points.map((p) => <li key={p} className="rounded-full bg-primary-foreground/10 px-3 py-1 text-sm ring-1 ring-primary-foreground/25">{p}</li>)}
      </ul>
    </div>
  );
}

const RAG = { red: "bg-[#ffc7ce] text-[#9c0006]", amber: "bg-[#ffeb9c] text-[#9c5700]", green: "bg-[#c6efce] text-[#006100]" } as const;
const cell = "border border-neutral-400 px-1 py-0.5";
const head = `${cell} bg-neutral-300 font-semibold`;

function StudentSheet() {
  const topics: [string, string, keyof typeof RAG][] = [["Energy", "75%", "green"], ["Forces", "36%", "red"], ["Practicals", "50%", "amber"]];
  const fixes: [string, string, string][] = [["2(e)", "1/3", "Link weight to gravitational field strength."], ["3(a)", "0/2", "A control variable stays the same."], ["7", "1/6", "Name the resultant force on the car."]];
  return (
    <div className="font-sans text-[10px] leading-tight text-neutral-900">
      <div className="flex justify-between font-bold"><span className="text-sm">Amelia J.</span><span className="text-sm">13/25</span></div>
      <table className="my-1.5 w-full border-collapse">
        <tbody>{topics.map(([t, p, r]) => <tr key={t}><td className={cell}>{t}</td><td className={`${cell} text-right ${RAG[r]}`}>{p}</td></tr>)}</tbody>
      </table>
      <div className="font-bold">Three to fix</div>
      <table className="w-full border-collapse">
        <tbody>{fixes.map(([q, m, t]) => <tr key={q}><td className={`${cell} font-bold`}>{q}</td><td className={`${cell} text-right`}>{m}</td><td className={cell}>{t}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function TryAgainSheet() {
  return (
    <div className="font-sans text-[10px] leading-tight text-neutral-900">
      <div className="flex justify-between font-bold"><span className="text-sm">Try it again</span><span className="text-sm text-neutral-500">overleaf</span></div>
      <table className="my-1.5 w-full border-collapse">
        <tbody>
          <tr><td className={head} colSpan={2}>3 · Linked to question 7</td></tr>
          <tr><td className={`${cell} font-bold`}>In depth</td><td className={cell}>Brakes give a backwards resultant force…</td></tr>
          <tr><td className={`${cell} font-bold`}>Now try</td><td className={cell}>Why does the bottle fly forward?</td></tr>
          <tr><td className={cell}>Answer</td><td className={`${cell} h-5`} /></tr>
        </tbody>
      </table>
      <div className="font-bold">Now the real one</div>
      <div className="mt-1 border border-neutral-400 p-1.5">
        <div className="text-[9px] font-semibold">7 &nbsp;A driver brakes hard…</div>
        {[0, 1, 2].map((i) => <div key={i} className="mt-2 border-b border-neutral-300" />)}
        <div className="mt-1 text-right text-[9px]">Last time 1/6 · This time __/6</div>
      </div>
    </div>
  );
}

function ClassGrid() {
  const qs = ["1", "2(a)", "2(e)", "3(a)", "4", "5", "6", "7"];
  const max = [2, 1, 3, 2, 1, 2, 3, 6];
  const rows: [string, number[]][] = [
    ["Amelia J.", [2, 1, 1, 0, 1, 2, 2, 1]],
    ["Ben S.", [2, 1, 3, 2, 1, 2, 3, 6]],
    ["Chloe P.", [1, 0, 2, 1, 1, 1, 3, 4]],
    ["Daniel O.", [2, 1, 3, 0, 0, 2, 1, 2]],
    ["Ella M.", [0, 1, 2, 2, 1, 1, 2, 3]],
  ];
  return (
    <div className="font-sans text-[10px] leading-tight text-neutral-900">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead><tr><th className={`${head} text-left`}>Class report</th>{qs.map((q) => <th key={q} className={`${head} text-center`}>{q}</th>)}<th className={`${head} text-right`}>Total</th></tr></thead>
          <tbody>
            {rows.map(([n, ms]) => (
              <tr key={n}><td className={`${cell} whitespace-nowrap`}>{n}</td>
                {ms.map((m, i) => <td key={i} className={`${cell} text-center ${m >= max[i]! ? "" : m === 0 ? RAG.red : RAG.amber}`}>{m}</td>)}
                <td className={`${cell} text-right font-bold`}>{ms.reduce((a, b) => a + b, 0)}/20</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <table className="mt-2 w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Q</th><th className={`${head} text-left`}>Misconception</th><th className={`${head} text-left`}>Teach next</th></tr></thead>
        <tbody>
          <tr><td className={`${cell} font-bold`}>3(a)</td><td className={cell}>“The thing you change is a control.”</td><td className={cell}>Sort variables: change, measure, keep the same (10 min)</td></tr>
          <tr><td className={`${cell} font-bold`}>7</td><td className={cell}>“A force pushes the shopping forward.”</td><td className={cell}>No resultant force: it keeps moving (15 min)</td></tr>
        </tbody>
      </table>
    </div>
  );
}
