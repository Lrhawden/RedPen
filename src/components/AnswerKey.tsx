import { useEffect, useState } from "react";
import { AlertTriangle, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChipList } from "@/components/ChipList";
import type { Guidance, Question } from "@/lib/data";
import { keyQueries, type KeyQuery } from "@/lib/answer-key";

type GPatch = Partial<Pick<Guidance, "accept" | "reject" | "approved">>;
type QPatch = Partial<Pick<Question, "mark_scheme" | "max_marks">>;

/**
 * The whole paper's answer key on one screen, for the teacher to check before anything is marked:
 * what earns each question's marks, the other wordings that will be accepted or refused, and a
 * question from the app wherever a mark scheme line can be read two ways (answer-key.ts).
 */
export function AnswerKey({ questions, guidance, onSave, onGuidance }: {
  questions: Question[];
  guidance: Map<string, Guidance>;
  onSave: (q: Question, patch: QPatch) => void;
  onGuidance: (q: Question, patch: GPatch) => void;
}) {
  const rows = questions.map((q) => {
    const checked = guidance.get(q.id)?.approved === true;
    return { q, checked, queries: checked ? [] : keyQueries(q) };
  });
  const open = rows.filter((r) => r.queries.length > 0).length;
  const done = rows.filter((r) => r.checked).length;
  const rest = rows.filter((r) => !r.checked && r.queries.length === 0);
  // The next question to check glows: one that needs a decision first, else the first not yet ticked.
  const nextId = (rows.find((r) => r.queries.length > 0) ?? rows.find((r) => !r.checked))?.q.id;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">Answer key</h2>
          <p className="text-sm text-muted-foreground">This is what every script will be marked against. Change any line or mark that is not what you want, and add wordings you would give the mark for. Changes here never affect papers you have already printed.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{done} of {questions.length} checked</span>
          {rest.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => rest.forEach((r) => onGuidance(r.q, { approved: true }))} title={open ? "Questions that need your decision are left for you to settle one by one." : undefined}>
              <CheckCheck className="h-4 w-4" />{open ? "Tick the others as checked" : "Tick all as checked"}
            </Button>
          )}
        </div>
      </div>
      {open > 0 && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-mark bg-mark-soft p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-mark" />
          <p><strong>{open} {open === 1 ? "line needs" : "lines need"} your decision.</strong> Each can be read in more than one way, and the paper cannot be marked ready until you have said which you mean.</p>
        </div>
      )}
      <div className="paper overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="w-16 px-3 py-2 font-medium">Question</th>
              <th className="w-14 px-3 py-2 font-medium">Marks</th>
              <th className="px-3 py-2 font-medium">Marks are given for</th>
              <th className="w-56 px-3 py-2 font-medium">Also accept</th>
              <th className="w-56 px-3 py-2 font-medium">Do not accept</th>
              <th className="w-20 px-3 py-2 text-center font-medium">Checked</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ q, checked, queries }) => (
              <KeyRow key={q.id} q={q} g={guidance.get(q.id)} checked={checked} queries={queries} next={q.id === nextId} onSave={(p) => onSave(q, p)} onGuidance={(p) => onGuidance(q, p)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function KeyRow({ q, g, checked, queries, next, onSave, onGuidance }: {
  q: Question;
  next: boolean;
  g: Guidance | undefined;
  checked: boolean;
  queries: KeyQuery[];
  onSave: (patch: QPatch) => void;
  onGuidance: (patch: GPatch) => void;
}) {
  const [scheme, setScheme] = useState(q.mark_scheme);
  useEffect(() => setScheme(q.mark_scheme), [q.mark_scheme]);
  const [marks, setMarks] = useState(String(q.max_marks));
  useEffect(() => setMarks(String(q.max_marks)), [q.max_marks]);
  const saveMarks = () => {
    const n = Math.round(Number(marks));
    if (Number.isFinite(n) && n >= 1 && n !== q.max_marks) onSave({ max_marks: n });
    else setMarks(String(q.max_marks));
  };
  // Tall enough to show the whole line or lines, counting long ones that wrap.
  const lines = Math.min(8, scheme.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 50)), 0));
  return (
    <>
      <tr className={queries.length ? "bg-mark-soft/40" : undefined}>
        <td className="px-3 pt-3 align-top font-display text-base">{q.number}</td>
        <td className="px-3 pt-2 align-top"><Input type="number" min={1} value={marks} aria-label={`Marks for question ${q.number}`} onChange={(e) => setMarks(e.target.value)} onBlur={saveMarks} className="h-8 w-14 px-2 text-sm" /></td>
        <td className="px-3 pt-2 align-top">
          <p className="mb-1 line-clamp-2 text-xs text-muted-foreground" title={q.question_text}>{q.question_text}</p>
          <Textarea rows={lines} value={scheme} aria-label={`Mark scheme for question ${q.number}`} onChange={(e) => setScheme(e.target.value)} onBlur={() => scheme !== q.mark_scheme && onSave({ mark_scheme: scheme })} className="min-h-0 py-1.5 text-sm" />
        </td>
        <td className="px-3 pt-2 align-top"><ChipList items={g?.accept ?? []} onChange={(v) => onGuidance({ accept: v })} placeholder="Add a wording…" /></td>
        <td className="px-3 pt-2 align-top"><ChipList items={g?.reject ?? []} onChange={(v) => onGuidance({ reject: v })} placeholder="Add a wording…" tone="reject" /></td>
        <td className="px-3 pt-3 text-center align-top"><Checkbox className={next ? "glow" : undefined} checked={checked} aria-label={`Question ${q.number} checked`} onCheckedChange={(v) => onGuidance({ approved: v === true })} /></td>
      </tr>
      <tr className={`border-b ${queries.length ? "bg-mark-soft/40" : ""}`}>
        <td colSpan={6} className="px-3 pb-3">
          {queries.map((query) => (
            <div key={query.kind} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-mark" />
              <span>{query.message}</span>
              {query.readings.map((r) => <Button key={r.label} size="sm" variant="outline" onClick={() => onSave({ mark_scheme: r.scheme })}>{r.label}</Button>)}
              {(query.kind === "alternatives" || query.kind === "marks_differ") && <Button size="sm" variant="ghost" onClick={() => onGuidance({ approved: true })}>Leave it as written</Button>}
              {query.kind === "alternatives" && <span className="basis-full pl-6 text-xs text-muted-foreground">Neither reading takes in other forms of a word ("retina" for "retinal"). Add any other wording you would give the mark for under Also accept.</span>}
            </div>
          ))}
        </td>
      </tr>
    </>
  );
}
