import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ChevronRight, Gauge, ShieldCheck, Target, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";

const TAGLINE = "Your marking done, your evenings back, feedback that goes further.";

const DESCRIPTION = "Add a test, its mark scheme and your class list. Print a paper for every student, scan the pile once they have sat it, and get back marks, feedback for each student and a report for the teacher.";

export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: `RedPen — ${TAGLINE}` },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: `RedPen — ${TAGLINE}` },
      { property: "og:description", content: DESCRIPTION },
    ],
  }),
  component: Landing,
});

/** The six steps, told in pictures (unDraw, public/illustrations) with a few words each. */
const STEPS = [
  { img: "/illustrations/add-test.webp", label: "Add a test" },
  { img: "/illustrations/mark-scheme.webp", label: "Add the mark scheme" },
  { img: "/illustrations/class-list.webp", label: "Add your class list" },
  { img: "/illustrations/print.webp", label: "Print personalised papers" },
  { img: "/illustrations/scan.webp", label: "Do the test, scan the pile" },
  { img: "/illustrations/feedback.webp", label: "Feedback for students and teacher" },
];

const TRUST = [
  { icon: ShieldCheck, title: "Anonymous to the AI", text: "Students are known by a code. No names are ever sent." },
  { icon: UserCheck, title: "The teacher decides", text: "Every mark can be changed, and unsure answers are flagged." },
  { icon: Target, title: "Checked against a teacher", text: "86% of answers given the teacher's exact mark." },
  { icon: Gauge, title: "Pence per script", text: "Costs shown as you go, with a monthly limit." },
];

function Landing() {
  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost"><Link to="/how-it-works">How it works</Link></Button>
          <Button asChild variant="ghost"><Link to="/pricing">Pricing</Link></Button>
          <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 pb-16 pt-8 sm:px-6 md:grid-cols-[1.1fr_1fr] md:pb-20 md:pt-16">
          <div>
            <p className="mb-5 text-base font-medium text-mark sm:text-lg">{TAGLINE}</p>
            <h1 className="font-display text-[2.6rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-[3.4rem]">
              Set the test.<br />Scan the pile.<br />Get it back <span className="text-mark">marked.</span>
            </h1>
            <p className="mt-8 max-w-lg text-lg leading-relaxed text-muted-foreground">
              Then <span className="font-medium text-foreground">detailed feedback</span> that shows every student what to fix, and every teacher what to teach next.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Button asChild size="lg"><Link to="/auth">Sign in</Link></Button>
              <Button asChild size="lg" variant="outline"><a href="#feedback">See the feedback <ChevronRight className="h-4 w-4" /></a></Button>
            </div>
          </div>
          <img src="/illustrations/cover.webp" alt="A pile of test papers going through a scanner and coming out as a student feedback sheet and a class report" className="mx-auto hidden w-full max-w-xl rounded-3xl md:block" />
        </section>

        <section id="how" className="mx-auto max-w-7xl scroll-mt-6 px-4 pb-20 sm:px-6">
          <h2 className="mb-10 text-center font-display text-3xl font-medium">How it works</h2>
          <ol className="grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 xl:grid-cols-6">
            {STEPS.map((s, i) => {
              const last = i === STEPS.length - 1;
              return (
                <li key={s.label} className="relative flex flex-col items-center text-center">
                  <span className={`z-10 -mb-5 grid h-10 w-10 place-items-center rounded-full text-lg font-semibold text-primary-foreground shadow ${last ? "bg-mark" : "bg-primary"}`}>{i + 1}</span>
                  <div className={`w-full overflow-hidden rounded-2xl border bg-card shadow-sm ${last ? "ring-2 ring-mark ring-offset-2 ring-offset-background" : ""}`}>
                    <img src={s.img} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  </div>
                  <p className={`mt-4 text-base font-semibold leading-snug ${last ? "text-mark" : ""}`}>{s.label}</p>
                  {!last && <ChevronRight className="absolute -right-5 top-[45%] hidden h-5 w-5 text-muted-foreground xl:block" aria-hidden />}
                </li>
              );
            })}
          </ol>
        </section>

        <FeedbackSection />

        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <h2 className="text-center font-display text-3xl font-medium">Built for schools</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map((p) => (
              <div key={p.title} className="flex flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-8 text-center shadow-sm">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10"><p.icon className="h-7 w-7 text-primary" aria-hidden /></span>
                <p className="font-display text-xl font-medium">{p.title}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">{p.text}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-muted-foreground">
            <Link to="/privacy" className="underline underline-offset-4">Privacy and data protection</Link>, with a summary for your school.
          </p>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-7xl justify-between px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span>Private preview, by invitation.</span>
          <span className="flex gap-4"><Link to="/how-it-works" className="underline underline-offset-4">How it works</Link><Link to="/pricing" className="underline underline-offset-4">Pricing</Link><Link to="/privacy" className="underline underline-offset-4">Privacy</Link></span>
        </div>
      </footer>
    </div>
  );
}

/*
 * Feedback is what the product is for, so it gets the most room: what each student and each teacher
 * actually receives, shown large as the real downloads look (sample data), with a few words beside each.
 */
function FeedbackSection() {
  return (
    <section id="feedback" className="scroll-mt-6 bg-primary text-primary-foreground">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <h2 className="max-w-3xl font-display text-4xl font-medium leading-tight sm:text-5xl">Feedback that improves learning, and results.</h2>

        <Showcase title="Every student" points={["Marks by topic and skill", "Two questions explained, model answer included", "Extension questions to close the gap"]}>
          <Viewer file="Amelia Jones · student sheet.pdf">
            <div className="grid gap-4 sm:grid-cols-2">
              <Page><StudentSheet /></Page>
              <Page><ExtensionSheet /></Page>
            </div>
          </Viewer>
        </Showcase>

        <Showcase title="Every teacher" points={["The whole class on one grid", "Misconceptions, with typical answers", "What to teach next"]}>
          <Viewer file="10X Forces test · class report.pdf">
            <Page><ClassReport /></Page>
          </Viewer>
        </Showcase>
      </div>
    </section>
  );
}

function Showcase({ title, points, children }: { title: string; points: string[]; children: ReactNode }) {
  return (
    <div className="mt-16 grid items-center gap-8 lg:grid-cols-[1fr_2.6fr]">
      <div>
        <h3 className="font-display text-3xl font-medium">{title}</h3>
        <ul className="mt-5 grid gap-3">
          {points.map((p) => (
            <li key={p} className="flex gap-3 text-lg leading-snug"><span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-mark-soft" aria-hidden />{p}</li>
          ))}
        </ul>
      </div>
      {children}
    </div>
  );
}

/** A PDF open in a document viewer: a title bar, then the pages on grey. */
function Viewer({ file, children }: { file: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl bg-neutral-100 shadow-2xl ring-1 ring-black/10" aria-hidden>
      <div className="flex items-center gap-2 border-b border-neutral-300 bg-neutral-200 px-4 py-2.5">
        <span className="h-3 w-3 rounded-full bg-[#ff5f57]" /><span className="h-3 w-3 rounded-full bg-[#febc2e]" /><span className="h-3 w-3 rounded-full bg-[#28c840]" />
        <span className="ml-3 truncate text-sm text-neutral-600">{file}</span>
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </div>
  );
}

function Page({ children }: { children: ReactNode }) {
  return <div className="bg-white p-4 text-neutral-900 shadow-md sm:p-5">{children}</div>;
}

/* The spreadsheet look of the real downloads (concise.browser.ts): thin grey grid, grey bold header, conditional-formatting fills. */
const RAG = { red: "bg-[#ffc7ce] text-[#9c0006]", amber: "bg-[#ffeb9c] text-[#9c5700]", green: "bg-[#c6efce] text-[#006100]" } as const;
const cell = "border border-neutral-400 px-1.5 py-1";
const head = `${cell} bg-neutral-300 font-semibold`;
const doc = "font-sans text-[11px] leading-snug sm:text-xs";

function SheetTitle({ left, right, sub }: { left: string; right?: string; sub: string }) {
  return (
    <div className="mb-3">
      <div className="flex justify-between text-base font-bold"><span>{left}</span>{right && <span>{right}</span>}</div>
      <div className="text-neutral-600">{sub}</div>
    </div>
  );
}

/* A student's own sheet is green only: marks gained, light green for part of them, white for none (SHADE, concise.browser.ts). */
const SHADE = { full: "bg-[#a0daab] text-[#005000]", part: "bg-[#daf0de]", none: "" } as const;

function StudentSheet() {
  const topics: [string, string, string, keyof typeof SHADE][] = [["Energy", "6/8", "75%", "full"], ["Forces", "4/11", "36%", "none"], ["Required practicals", "3/6", "50%", "part"]];
  const parts: [string, string][] = [
    ["What you missed", "You wrote that the shopping is pushed forward. Say that the brakes slow the car, and nothing slows the shopping."],
    ["The idea", "An object keeps moving at the same speed unless a resultant force acts on it. The brakes act on the car. They do not act on the shopping."],
    ["How to answer it", "1. Say which object the force acts on. 2. Say what that force does to it. 3. Say what happens to the object with no force on it."],
    ["Key facts", "Resultant force: the one force that has the same effect as all the forces together"],
    ["Where marks are lost", "Writing that a force throws the shopping forward. No force pushes it forward."],
    ["Model answer", "The brakes give the car a backwards resultant force (1), so the car slows down (1). No resultant force acts on the shopping (1), so it keeps moving forward at the same speed (1)."],
  ];
  return (
    <div className={doc}>
      <SheetTitle left="Amelia Jones" right="13 / 25" sub="10X, Forces test" />
      <table className="w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Topic</th><th className={`${head} text-right`}>Score</th><th className={`${head} text-right`}>You</th><th className={`${head} text-right`}>Class</th></tr></thead>
        <tbody>{topics.map(([t, s, p, r]) => <tr key={t}><td className={cell}>{t}</td><td className={`${cell} text-right`}>{s}</td><td className={`${cell} text-right ${SHADE[r]}`}>{p}</td><td className={`${cell} text-right`}>61%</td></tr>)}</tbody>
      </table>
      <p className="my-2"><b>Revise first:</b> Forces</p>
      <div className="mb-1 font-bold">Two questions explained</div>
      <table className="w-full border-collapse">
        <thead><tr><th className={`${head} text-left`}>Question 7</th><th className={`${head} text-right`}>Your mark 1/6</th></tr></thead>
        <tbody>{parts.map(([label, text]) => <tr key={label}><td className={`${cell} whitespace-nowrap align-top font-bold`}>{label}</td><td className={cell}>{text}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function ExtensionSheet() {
  const questions = [
    "What is a resultant force?",
    "A bus stops suddenly. Why do the standing passengers move forward?",
    "A cyclist stops suddenly. Why does the bottle in the basket fly forward?",
    "A car speeds up quickly. Predict what happens to a ball on the back seat, and explain why.",
  ];
  return (
    <div className={doc}>
      <SheetTitle left="Amelia Jones" right="Extension questions" sub="10X, Forces test" />
      <p className="mb-2">The questions below are explained on this sheet, each with a model answer. Read the explanations again, then answer these new questions on the same ideas.</p>
      <table className="w-full border-collapse">
        <tbody>
          <tr><td className={head} colSpan={2}>Question 7</td></tr>
          {questions.flatMap((q, i) => [
            <tr key={q}><td className={`${cell} font-bold`}>{i + 1}</td><td className={cell}>{q}</td></tr>,
            <tr key={`${q} box`}><td className={`${cell} h-9`} colSpan={2} /></tr>,
          ])}
        </tbody>
      </table>
    </div>
  );
}

function ClassReport() {
  const qs = ["1", "2(a)", "2(e)", "3(a)", "3(b)", "4", "5", "6", "7"];
  const max = [2, 1, 3, 2, 2, 1, 2, 3, 6];
  const rows: [string, number[]][] = [
    ["Ben Smith", [2, 1, 3, 2, 2, 1, 2, 3, 6]],
    ["Chloe Patel", [1, 0, 2, 1, 2, 1, 1, 3, 4]],
    ["Amelia Jones", [2, 1, 1, 0, 1, 1, 2, 2, 1]],
    ["Ella Murphy", [0, 1, 2, 2, 1, 1, 1, 2, 3]],
    ["Daniel Okafor", [2, 1, 3, 0, 0, 0, 2, 1, 2]],
    ["Faisal Khan", [1, 1, 1, 0, 2, 1, 0, 1, 2]],
  ];
  const total = max.reduce((a, b) => a + b, 0);
  const full = max.map((m, i) => rows.filter(([, ms]) => ms[i]! >= m).length);
  return (
    <div className={doc}>
      <SheetTitle left="10X, Forces test" sub="Class report" />
      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr><th className={`${head} text-left`}>Question</th>{qs.map((q) => <th key={q} className={`${head} text-center`}>{q}</th>)}<th className={`${head} text-right`}>Total</th></tr></thead>
            <tbody>
              {rows.map(([n, ms]) => (
                <tr key={n}><td className={`${cell} whitespace-nowrap`}>{n}</td>
                  {ms.map((m, i) => <td key={i} className={`${cell} text-center ${m >= max[i]! ? "" : m === 0 ? RAG.red : RAG.amber}`}>{m}</td>)}
                  <td className={`${cell} text-right font-bold`}>{ms.reduce((a, b) => a + b, 0)}/{total}</td></tr>
              ))}
              <tr><td className={`${cell} font-bold`}>Full marks</td>{full.map((f, i) => <td key={i} className={`${cell} text-center ${f / rows.length < 0.4 ? RAG.red : f / rows.length < 0.7 ? RAG.amber : RAG.green}`}>{f}</td>)}<td className={`${cell} text-right`}>of {rows.length}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <div className="mb-1 font-bold">What to teach next</div>
          <table className="w-full border-collapse">
            <thead><tr><th className={`${head} text-left`}>Q</th><th className={`${head} text-left`}>Misconception</th><th className={`${head} text-left`}>Teach</th></tr></thead>
            <tbody>
              <tr><td className={`${cell} font-bold`}>3(a)</td><td className={cell}>“The thing you change is a control.”</td><td className={cell}>Sort variables: change, measure, keep the same.</td></tr>
              <tr><td className={`${cell} font-bold`}>7</td><td className={cell}>“A force pushes the shopping forward.”</td><td className={cell}>No resultant force on the shopping: it keeps moving.</td></tr>
              <tr><td className={`${cell} font-bold`}>2(e)</td><td className={cell}>“Mass and weight are the same.”</td><td className={cell}>W = m g: weight changes with g, mass does not.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
