import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ChevronRight, Gauge, ShieldCheck, Target, UserCheck } from "lucide-react";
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
            <div className="mt-6 h-1 w-16 rounded-full bg-primary/40" aria-hidden />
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
                <span className="z-10 -mb-4 grid h-9 w-9 place-items-center rounded-full bg-primary font-semibold text-primary-foreground shadow">{i + 1}</span>
                <div className="w-full overflow-hidden rounded-2xl border bg-card shadow-sm">
                  <img src={s.img} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                </div>
                <p className="mt-3 text-sm font-medium leading-snug">{s.label}</p>
                {i < STEPS.length - 1 && <ChevronRight className="absolute -right-4 top-[45%] hidden h-5 w-5 text-muted-foreground lg:block" aria-hidden />}
              </li>
            ))}
          </ol>
        </section>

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
