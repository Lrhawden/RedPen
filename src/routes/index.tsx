import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Test-Marking — AI marking for GCSE science" },
      { name: "description", content: "Scan a class set of GCSE science papers and get them back marked, with feedback under every question." },
      { property: "og:title", content: "Test-Marking — AI marking for GCSE science" },
      { property: "og:description", content: "Scan a class set of GCSE science papers and get them back marked, with feedback under every question." },
    ],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Logo />
        <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
      </header>
      <main className="mx-auto grid max-w-5xl gap-12 px-6 pb-24 pt-12 md:grid-cols-[1.2fr_1fr] md:pt-24">
        <div>
          <h1 className="text-5xl font-medium leading-[1.05] md:text-6xl">
            Scan the pile.<br />Get it back <span className="text-mark italic">marked</span>.
          </h1>
          <p className="mt-6 max-w-md text-lg text-muted-foreground">
            Test-Marking reads handwritten GCSE science papers, marks every answer against the mark scheme, and flags anything it's unsure of for you to check.
          </p>
          <div className="mt-8 flex gap-3">
            <Button asChild size="lg"><Link to="/auth">Get started</Link></Button>
          </div>
        </div>
        <div className="paper margin-rule relative p-6 pl-14 font-display text-lg leading-8">
          <p className="text-muted-foreground">03.2 &nbsp;Explain why the rate increases.</p>
          <p className="mt-2">The particles have more energy so collide more often…</p>
          <p className="mt-4 text-base text-mark">✓ 2/3 · Add "successful collisions" for the final mark.</p>
        </div>
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-8 text-sm text-muted-foreground sm:px-6"><Link to="/privacy" className="underline underline-offset-4">Privacy</Link></footer>
    </div>
  );
}
