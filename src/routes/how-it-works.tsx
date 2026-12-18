import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/Logo";

/*
 * "How it works": what RedPen does, step by step, for a teacher who must explain it to a colleague or a
 * leader (owner's request, December 2026). Written to the rules of Simplified Technical English
 * (ASD-STE100): short sentences, active voice, one instruction or one fact in each sentence, one word for
 * one thing. Keep it that way when you change it, and keep every fact true to the code (AGENTS.md).
 */

const DESCRIPTION = "What RedPen does with a class set, step by step: printing, scanning, reading, marking, checks, feedback and privacy.";

export const Route = createFileRoute("/how-it-works")({
  head: () => ({ meta: [
    { title: "How it works — RedPen" },
    { name: "description", content: DESCRIPTION },
    { property: "og:title", content: "How it works — RedPen" },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:type", content: "article" },
  ] }),
  component: HowItWorks,
});

const SECTIONS = [
  { id: "summary", title: "Summary" },
  { id: "setup", title: "1. Before the test" },
  { id: "scan", title: "2. After the test" },
  { id: "read", title: "3. Reading" },
  { id: "mark", title: "4. Marking" },
  { id: "checks", title: "5. Checks" },
  { id: "teacher", title: "6. What you check" },
  { id: "feedback", title: "7. Feedback and reports" },
  { id: "privacy", title: "8. Privacy" },
  { id: "results", title: "9. Test results" },
] as const;

function HowItWorks() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <Link to="/" aria-label="RedPen home"><Logo /></Link>
        <nav className="flex items-center gap-1">
          <Button asChild variant="ghost"><Link to="/pricing">Pricing</Link></Button>
          <Button asChild variant="ghost"><Link to="/auth">Sign in</Link></Button>
        </nav>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-20 sm:px-6 lg:grid-cols-[14rem_1fr]">
        <aside className="hidden lg:block">
          <nav className="sticky top-6 grid gap-1 text-sm" aria-label="Sections">
            {SECTIONS.map((s) => <a key={s.id} href={`#${s.id}`} className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground">{s.title}</a>)}
          </nav>
        </aside>

        <main className="max-w-3xl">
          <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">How it works</h1>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
            This page tells you what RedPen does with a class set. Use it to explain RedPen to a colleague, a leader or a parent.
          </p>

          <Section id="summary" title="Summary">
            <Steps items={[
              "You print the test. Each paper has a QR code for the student.",
              "The students do the test. You scan the papers.",
              "AI reads the handwriting. Two or three AI markers mark each answer against your mark scheme.",
              "Where the markers do not agree, a senior AI examiner decides.",
              "You check only the answers where the mark is in doubt, and a small random sample.",
              "Each student gets one page of feedback. You get a class report.",
            ]} numbered />
          </Section>

          <Section id="setup" title="1. Before the test">
            <Steps items={[
              "Add the test. Upload the mark scheme, as a PDF or a Word file. Upload the question paper too: it shows RedPen where each answer is.",
              "RedPen copies the mark scheme into an answer key, one row for each question.",
              "AI adds to each row the other wordings to accept and to refuse, and the key words. This lets the markers give marks for correct answers in different words.",
              "Check the answer key. Change a row if it is wrong. Tick it when it is correct.",
              "Add your class list.",
              "Print the papers. Each page has the student's code and a QR code. The student's name is not on the QR code.",
            ]} numbered />
            <Note>RedPen has notes from AQA GCSE Physics examiner reports. It uses them only on AQA physics papers.</Note>
          </Section>

          <Section id="scan" title="2. After the test">
            <Steps items={[
              "Scan the papers on the photocopier. One PDF for the whole class is correct.",
              "Upload the PDF, or email it to your RedPen scan address if your school has set one up.",
              "If the PDF is very large, RedPen cuts it into smaller parts. The page order does not change.",
              "RedPen reads the QR codes and puts each page with the correct student.",
              "Check the split. Move a page if it is in the wrong place. Then confirm.",
            ]} numbered />
            <p>After you confirm, the work continues on RedPen's servers. You can close the page.</p>
          </Section>

          <Section id="read" title="3. Reading">
            <p>An AI reader reads each answer and writes down the words. The reader does not see the mark scheme. This stops it from reading what it expects to see.</p>
            <p>A second reader checks the reading of calculations, one-number answers and any writing that the first reader was not sure of. If the two readings are different, the markers get the image of the answer and read it themselves.</p>
            <p>RedPen compares each page with the blank paper. If there is no new ink in an answer space, RedPen records the answer as not attempted.</p>
          </Section>

          <Section id="mark" title="4. Marking">
            <p>Each type of question gets a different number of markers. Each marker has a different task.</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead><tr className="border-b"><th className="py-2 pr-4 font-medium">Question</th><th className="py-2 pr-4 font-medium">Markers</th><th className="py-2 font-medium">If they do not agree</th></tr></thead>
                <tbody className="align-top">
                  <Row q="Multiple choice, or one mark for one word" m="One marker: Strict" d="—" />
                  <Row q="Most questions" m="Two markers: Strict and Meaning" d="A senior AI examiner decides" />
                  <Row q="Extended answers (6 marks)" m="Three stronger markers: Strict, Meaning and Sceptic" d="The majority decides if they are one mark apart. If not, a senior AI examiner decides" />
                </tbody>
              </table>
            </div>
            <ul className="grid gap-2">
              <Term name="Strict">gives marks only for what the mark scheme says.</Term>
              <Term name="Meaning">gives marks for the correct idea in the student's own words.</Term>
              <Term name="Sceptic">looks for reasons not to give the mark.</Term>
            </ul>
            <p>All markers use the exam board's marking rules. You set how strict the marking is for each class: supportive, standard or exam. Supportive gives the mark for the correct idea in everyday words. Exam gives the mark only at exam board standard.</p>
          </Section>

          <Section id="checks" title="5. Checks">
            <p>RedPen does these checks without AI. They find errors that AI can make.</p>
            <ul className="grid gap-2">
              <Term name="Possible misread.">A word is one letter away from a word in the mark scheme, for example "tendan" and "tendon". The markers get the image and read the answer again.</Term>
              <Term name="Short answers.">An answer of one number or one letter is easy to misread. The markers get the image.</Term>
              <Term name="Writing not read.">There is ink in the answer space but no reading. The markers get the image.</Term>
              <Term name="Calculations.">RedPen does the student's calculation again. If an answer gets full marks but does not agree with its working, RedPen flags it.</Term>
            </ul>
          </Section>

          <Section id="teacher" title="6. What you check">
            <p>You stay in control of the marks. RedPen flags an answer for you only when your decision can change the mark:</p>
            <ul className="grid list-disc gap-1.5 pl-5">
              <li>The senior AI examiner was not sure, or it gave a mark that no marker gave.</li>
              <li>A marker was not sure, after it saw the image of the answer.</li>
              <li>The markers of a 6-mark answer gave different marks.</li>
              <li>RedPen could not find the answer, or a full-mark calculation does not agree with its working.</li>
              <li>The answer is a graph or a diagram.</li>
            </ul>
            <p>RedPen also picks a random check: one 6-mark answer from each of five students in the class. This lets you see how the AI marks long answers.</p>
            <p>When you change a mark, RedPen shows you other answers with the same meaning. You can give them the same mark in one step. RedPen can add your decision to the answer key for the next class.</p>
          </Section>

          <Section id="feedback" title="7. Feedback and reports">
            <ul className="grid list-disc gap-1.5 pl-5">
              <li>Each student gets one page: marks by topic and by skill, every question's mark, and two questions explained in full, with a model answer.</li>
              <li>On the back there are new questions on the same two ideas, from easy to hard. A partner marks them with an answer slip.</li>
              <li>The feedback looks for patterns first. If a student did not write a unit in two questions, the feedback says this once, with the two question numbers.</li>
              <li>You can set a reading age for a class or a student. The feedback is then written for that reading age.</li>
              <li>The class report shows the whole class on one grid, the common errors, and what to teach next.</li>
            </ul>
          </Section>

          <Section id="privacy" title="8. Privacy">
            <ul className="grid list-disc gap-1.5 pl-5">
              <li>The AI never gets a student's name. Students are known by a code.</li>
              <li>Before a page goes to the AI, RedPen removes any writing outside the answer spaces on the front page.</li>
              <li>The AI is Claude, from Anthropic. RedPen sends it the answers, never the names.</li>
            </ul>
            <p>For full details, and a summary for your data protection officer, see <Link to="/privacy" className="underline underline-offset-4">Privacy</Link>.</p>
          </Section>

          <Section id="results" title="9. Test results">
            <p>In November 2026 a teacher marked a Year 10 class by hand: 20 scripts and 440 answers. RedPen then marked the same scripts seven times.</p>
            <ul className="grid list-disc gap-1.5 pl-5">
              <li>RedPen gave the same mark as the teacher on 84% to 88% of answers. Usually it was 86%.</li>
              <li>On average, a student's total was 1.5 marks from the teacher's total.</li>
              <li>16 of the 20 totals were within two marks of the teacher's total.</li>
              <li>The errors were balanced: as many marks too high as too low.</li>
            </ul>
            <Note>Two teachers do not always give the same mark. RedPen flags answers where the mark is in doubt, so that you decide them.</Note>
          </Section>
        </main>
      </div>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl justify-between px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span>Private preview, by invitation.</span>
          <span className="flex gap-4"><Link to="/" className="underline underline-offset-4">Home</Link><Link to="/pricing" className="underline underline-offset-4">Pricing</Link><Link to="/privacy" className="underline underline-offset-4">Privacy</Link></span>
        </div>
      </footer>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-12 grid scroll-mt-6 gap-4 leading-relaxed">
      <h2 className="font-display text-2xl font-medium">{title}</h2>
      {children}
    </section>
  );
}

function Steps({ items, numbered }: { items: string[]; numbered?: boolean }) {
  const Tag = numbered ? "ol" : "ul";
  return <Tag className={`grid gap-2 pl-5 ${numbered ? "list-decimal" : "list-disc"}`}>{items.map((t) => <li key={t} className="pl-1">{t}</li>)}</Tag>;
}

function Term({ name, children }: { name: string; children: ReactNode }) {
  return <li><strong className="font-medium">{name}</strong> {children}</li>;
}

function Row({ q, m, d }: { q: string; m: string; d: string }) {
  return <tr className="border-b"><td className="py-2 pr-4">{q}</td><td className="py-2 pr-4">{m}</td><td className="py-2">{d}</td></tr>;
}

function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border-l-4 border-mark bg-card px-4 py-3 text-sm">{children}</p>;
}
