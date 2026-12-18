import { useEffect, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, GripVertical, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChipList } from "@/components/ChipList";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import type { Guidance, Question } from "@/lib/data";
import { readBreakdown, type Breakdown } from "@/lib/feedback-tailoring";

export const TYPE_LABELS: Record<string, string> = {
  multiple_choice: "Multiple choice",
  short: "Short answer",
  calculation: "Calculation",
  extended: "Extended (levels)",
  graph_diagram: "Graph / diagram",
};

type QPatch = Partial<Pick<Question, "number" | "max_marks" | "type" | "topic" | "page_number" | "question_text" | "mark_scheme">>;
type GPatch = Partial<Pick<Guidance, "concept" | "accept" | "reject" | "keywords" | "approved">>;

export function QuestionCard({ q, guidance, onSave, onDelete, onGuidance, onBreakdown }: {
  q: Question;
  guidance: Guidance | undefined;
  onSave: (patch: QPatch) => void;
  onDelete: () => void;
  onGuidance: (patch: GPatch) => void;
  onBreakdown: (b: Breakdown) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: q.id });
  const [f, setF] = useState(q);
  const [open, setOpen] = useState(false);
  const [concept, setConcept] = useState(guidance?.concept ?? "");
  useEffect(() => setF(q), [q]);
  useEffect(() => setConcept(guidance?.concept ?? ""), [guidance?.concept]);
  const missing = !q.mark_scheme.trim() || q.max_marks <= 0;

  const blurSave = <K extends keyof QPatch>(k: K, v: QPatch[K]) => {
    if (v !== q[k]) onSave({ [k]: v } as QPatch);
  };

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`paper p-4 sm:p-5 ${isDragging ? "z-10 opacity-80 shadow-lg" : ""} ${missing ? "border-mark" : ""}`}>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" className="mb-2 cursor-grab touch-none text-muted-foreground" aria-label="Drag to reorder" {...attributes} {...listeners}><GripVertical className="h-5 w-5" /></button>
        <div className="grid w-24 gap-1"><Label className="text-xs">Number</Label>
          <Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} onBlur={() => f.number.trim() && blurSave("number", f.number.trim())} className="font-display text-lg" /></div>
        <div className="grid w-20 gap-1"><Label className="text-xs">Marks</Label>
          <Input type="number" min={0} value={f.max_marks} onChange={(e) => setF({ ...f, max_marks: Math.max(0, Math.round(Number(e.target.value) || 0)) })} onBlur={() => blurSave("max_marks", f.max_marks)} /></div>
        <div className="grid w-44 gap-1"><Label className="text-xs">Type</Label>
          <Select value={f.type ?? "short"} onValueChange={(v) => { setF({ ...f, type: v }); onSave({ type: v }); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(TYPE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="grid min-w-32 flex-1 gap-1"><Label className="text-xs">Topic</Label>
          <Input value={f.topic ?? ""} onChange={(e) => setF({ ...f, topic: e.target.value })} onBlur={() => blurSave("topic", f.topic?.trim() || null)} /></div>
        <div className="grid w-20 gap-1"><Label className="text-xs">Page</Label>
          <Input type="number" min={1} value={f.page_number ?? ""} onChange={(e) => setF({ ...f, page_number: e.target.value ? Math.round(Number(e.target.value)) : null })} onBlur={() => blurSave("page_number", f.page_number)} /></div>
        <ConfirmDelete trigger={<Button variant="ghost" size="icon" aria-label={`Delete question ${q.number}`}><Trash2 className="h-4 w-4" /></Button>} title={`Delete question ${q.number}?`} body="Its mark scheme and expanded guidance will be removed." onConfirm={onDelete} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="grid gap-1"><Label className="text-xs">Question</Label>
          <Textarea rows={3} value={f.question_text} onChange={(e) => setF({ ...f, question_text: e.target.value })} onBlur={() => blurSave("question_text", f.question_text)} /></div>
        <div className="grid gap-1"><Label className="text-xs">Mark scheme{!q.mark_scheme.trim() && <span className="text-mark"> — required</span>}</Label>
          <Textarea rows={3} value={f.mark_scheme} onChange={(e) => setF({ ...f, mark_scheme: e.target.value })} onBlur={() => blurSave("mark_scheme", f.mark_scheme)} className="font-mono text-xs" /></div>
      </div>
      {guidance && (
        <div className="mt-4 border-t pt-3">
          <div className="flex items-center justify-between gap-3">
            <button type="button" className="flex items-center gap-1 text-sm font-medium" onClick={() => setOpen(!open)}>
              <ChevronDown className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />Expanded scheme
              <span className="font-normal text-muted-foreground">· {guidance.accept.length} accept · {guidance.reject.length} reject</span>
            </button>
            <label className="flex items-center gap-2 text-sm">Approved<Switch checked={guidance.approved} onCheckedChange={(v) => onGuidance({ approved: v })} /></label>
          </div>
          {open && (
            <div className="mt-3 grid gap-4">
              <div className="grid gap-1"><Label className="text-xs">Concept</Label>
                <Textarea rows={2} value={concept} onChange={(e) => setConcept(e.target.value)} onBlur={() => concept !== guidance.concept && onGuidance({ concept })} /></div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid content-start gap-1"><Label className="text-xs">Accept</Label><ChipList items={guidance.accept} onChange={(v) => onGuidance({ accept: v })} placeholder="Add an accepted wording…" /></div>
                <div className="grid content-start gap-1"><Label className="text-xs">Reject</Label><ChipList items={guidance.reject} onChange={(v) => onGuidance({ reject: v })} placeholder="Add a near-miss (reason)…" tone="reject" /></div>
              </div>
              <div className="grid gap-1"><Label className="text-xs">Keywords</Label><ChipList items={guidance.keywords} onChange={(v) => onGuidance({ keywords: v })} placeholder="Add a keyword…" tone="keyword" /></div>
            </div>
          )}
        </div>
      )}
      <BreakdownEditor value={q.breakdown} onSave={onBreakdown} />
    </div>
  );
}

/** In the order the student's sheet prints them. A breakdown's older parts that are no longer printed are kept as stored. */
const BREAKDOWN_FIELDS = [
  ["explainer", "The idea (two or three sentences)", 3],
  ["steps", "How to answer it (one step per line)", 3],
  ["key_facts", "Key facts (one per line, as \"Term: what it means\")", 3],
  ["mistake", "Where marks are lost", 2],
  ["model_answer", "Model answer", 3],
  ["key_words", "Key words (one per line)", 3],
  ["extension_questions", "Extension questions (one per line: recall, same level, apply, stretch)", 5],
  ["extension_answers", "Extension answers (one per line, in the same order; printed only on the answer slips)", 5],
  ["practice_question", "Practice question (\"Try this\" on the full marked papers)", 2],
  ["practice_answer", "Practice answer", 2],
] as const;

/** The question's breakdown, written once for the paper and printed under feedback. Any edit marks it as the teacher's. */
function BreakdownEditor({ value, onSave }: { value: Question["breakdown"]; onSave: (b: Breakdown) => void }) {
  const stored = readBreakdown(value);
  const [open, setOpen] = useState(false);
  const toForm = (b: Breakdown | null) => ({ steps: (b?.steps ?? []).join("\n"), model_answer: b?.model_answer ?? "", mistake: b?.mistake ?? "", practice_question: b?.practice_question ?? "", practice_answer: b?.practice_answer ?? "", explainer: b?.explainer ?? "", key_words: (b?.key_words ?? []).join("\n"), key_facts: (b?.key_facts ?? []).join("\n"), extension_questions: (b?.extension_questions ?? []).join("\n"), extension_answers: (b?.extension_answers ?? []).join("\n") });
  const [f, setF] = useState(toForm(stored));
  const key = JSON.stringify(value ?? null);
  useEffect(() => setF(toForm(readBreakdown(value))), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!stored) return null;
  const save = () => {
    const lines = (x: string) => x.split("\n").map((l) => l.trim()).filter(Boolean);
    const next: Breakdown = { ...stored, steps: lines(f.steps), model_answer: f.model_answer.trim(), mistake: f.mistake.trim(), practice_question: f.practice_question.trim(), practice_answer: f.practice_answer.trim(), explainer: f.explainer.trim(), key_words: lines(f.key_words), key_facts: lines(f.key_facts), extension_questions: lines(f.extension_questions), extension_answers: lines(f.extension_answers), edited: true };
    const { edited: _a, ...was } = stored; const { edited: _b, ...now } = next;
    if (JSON.stringify(was) !== JSON.stringify(now)) onSave(next);
  };
  return (
    <div className="mt-4 border-t pt-3">
      <button type="button" className="flex items-center gap-1 text-sm font-medium" onClick={() => setOpen(!open)}>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />Breakdown for feedback
        <span className="font-normal text-muted-foreground">· {stored.edited ? "edited by you" : "written by AI"}</span>
      </button>
      {open && (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {BREAKDOWN_FIELDS.map(([k, label, rows]) => (
            <div key={k} className="grid gap-1"><Label className="text-xs">{label}</Label>
              <Textarea rows={rows} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} onBlur={save} /></div>
          ))}
        </div>
      )}
    </div>
  );
}
