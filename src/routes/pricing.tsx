import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/Logo";

/** Prices per class set, smallest bracket first. Change them here: the cards and the calculator both read this. */
export const SET_PRICES = [
  { upTo: 15, price: 5 },
  { upTo: 30, price: 9 },
  { upTo: 40, price: 12 },
] as const;

const LARGEST = SET_PRICES[SET_PRICES.length - 1]!;

/** What a set of `papers` costs: the smallest bracket that fits, and sets over the largest bracket split into more sets. */
export function setPrice(papers: number): number {
  if (papers <= 0) return 0;
  const full = Math.floor(papers / LARGEST.upTo);
  const rest = papers - full * LARGEST.upTo;
  const restPrice = rest === 0 ? 0 : SET_PRICES.find((b) => rest <= b.upTo)!.price;
  return full * LARGEST.price + restPrice;
}

const DESCRIPTION = "Pay per class set, from £5. No subscription, no contract, no sales call. Work out what RedPen costs your department in a year, and what it saves.";

export const Route = createFileRoute("/pricing")({
  head: () => ({ meta: [
    { title: "Pricing — RedPen" },
    { name: "description", content: DESCRIPTION },
    { property: "og:title", content: "Pricing — RedPen" },
    { property: "og:description", content: DESCRIPTION },
  ] }),
  component: Pricing,
});

const gbp = (n: number) => `£${n.toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const pence = (n: number) => `${Math.round(n * 100)}p`;

function Pricing() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" aria-label="RedPen home"><Logo /></Link>
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost"><Link to="/how-it-works">How it works</Link></Button>
          <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <section className="pt-8 text-center md:pt-14">
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">Clear prices. <span className="text-mark">No sales calls.</span></h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Pay for each class set you mark. No subscription, no contract, nothing to ask for a quote on.
          </p>
        </section>

        <section className="mt-12 grid gap-5 md:grid-cols-3" aria-label="Prices per class set">
          {SET_PRICES.map((b, i) => (
            <div key={b.upTo} className={`rounded-2xl border bg-card p-7 shadow-sm ${i === 1 ? "ring-2 ring-mark ring-offset-2 ring-offset-background" : ""}`}>
              <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Up to {b.upTo} papers</p>
              <p className="mt-3 font-display text-5xl font-semibold">{gbp(b.price)}</p>
              <p className="mt-1 text-sm text-muted-foreground">per class set · {pence(b.price / b.upTo)} a paper at {b.upTo}</p>
            </div>
          ))}
        </section>

        <ul className="mx-auto mt-8 grid max-w-3xl gap-2 text-sm sm:grid-cols-2">
          {[
            "Every set includes marks, student feedback sheets and a class report",
            "Departments and schools pay the same, per set",
            "Bigger sets are split: 45 papers is a 40 and a 15",
          ].map((t) => (
            <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mark" aria-hidden />{t}</li>
          ))}
        </ul>

        <Calculator />
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl justify-between px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span>Private preview, by invitation.</span>
          <span className="flex gap-4"><Link to="/" className="underline underline-offset-4">Home</Link><Link to="/privacy" className="underline underline-offset-4">Privacy</Link></span>
        </div>
      </footer>
    </div>
  );
}

/** A number field that keeps what the teacher types, and gives the calculator 0 for anything blank or negative. */
function Field({ id, label, hint, value, onChange, step = 1 }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; step?: number }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="decimal" min={0} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const num = (s: string) => { const n = Number(s); return Number.isFinite(n) && n > 0 ? n : 0; };

function Calculator() {
  const [sets, setSets] = useState("12");
  const [papers, setPapers] = useState("30");
  const [hours, setHours] = useState("3");
  const [rate, setRate] = useState("45");

  const nSets = Math.round(num(sets));
  const nPapers = Math.round(num(papers));
  const cost = nSets * setPrice(nPapers);
  const hoursSaved = nSets * num(hours);
  const timeValue = hoursSaved * num(rate);
  const ratio = cost > 0 ? timeValue / cost : 0;

  const summary = `Marking ${nSets} class set${nSets === 1 ? "" : "s"} of ${nPapers} papers a year with RedPen costs ${gbp(cost)}. ` +
    `Marked by hand, the same sets take about ${hoursSaved.toLocaleString("en-GB")} hours of teacher time, worth ${gbp(Math.round(timeValue))} at ${gbp(num(rate))} an hour.`;

  return (
    <section id="calculator" className="mt-20 scroll-mt-6 overflow-hidden rounded-3xl border bg-card shadow-sm">
      <div className="grid md:grid-cols-[1fr_1.1fr]">
        <div className="grid content-start gap-5 p-7 sm:p-9">
          <div>
            <h2 className="font-display text-3xl font-medium">What would it cost you?</h2>
            <p className="mt-2 text-muted-foreground">For one teacher, a department or a whole school. Change the numbers to match yours.</p>
          </div>
          <Field id="sets" label="Class sets marked a year" hint="Every class, every assessment, added up." value={sets} onChange={setSets} />
          <Field id="papers" label="Papers in a set" value={papers} onChange={setPapers} />
          <Field id="hours" label="Hours to mark a set by hand" value={hours} onChange={setHours} step={0.5} />
          <Field id="rate" label="Cost of an hour of teacher time (£)" hint="Salary plus employer pension and National Insurance. £40–£50 is typical for an experienced teacher." value={rate} onChange={setRate} />
        </div>

        <div className="grid content-start gap-6 bg-primary p-7 text-primary-foreground sm:p-9" aria-live="polite">
          <Result label="RedPen for the year" value={gbp(cost)} sub={nSets > 0 && nPapers > 0 ? `${gbp(setPrice(nPapers))} a set` : "Add your sets and papers"} big />
          <div className="grid grid-cols-2 gap-6">
            <Result label="Marking hours saved" value={hoursSaved.toLocaleString("en-GB")} />
            <Result label="Value of that time" value={gbp(Math.round(timeValue))} />
          </div>
          {ratio >= 1 && (
            <p className="rounded-xl bg-white/10 p-4 text-lg leading-snug">
              Every <strong>£1</strong> spent on RedPen saves about <strong className="text-mark-soft">{gbp(Math.round(ratio))}</strong> of teacher time.
            </p>
          )}
          <div className="grid gap-2">
            <p className="text-sm font-medium text-primary-foreground/80">For your business case</p>
            <p className="rounded-xl bg-white p-4 text-sm leading-relaxed text-neutral-900">{summary}</p>
            <CopyButton text={summary} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Result({ label, value, sub, big }: { label: string; value: string; sub?: string; big?: boolean }) {
  return (
    <div>
      <p className="text-sm font-medium text-primary-foreground/80">{label}</p>
      <p className={`font-display font-semibold ${big ? "text-5xl" : "text-3xl"}`}>{value}</p>
      {sub && <p className="text-sm text-primary-foreground/80">{sub}</p>}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="secondary" className="w-fit" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* clipboard blocked: the text is on screen to copy by hand */ }
    }}>{done ? "Copied" : "Copy this"}</Button>
  );
}
