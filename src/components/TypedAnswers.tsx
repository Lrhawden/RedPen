import { useMemo, useRef, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, FileDown, FileUp, Keyboard, Loader2, Mail, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Paper, Question, Region, Student } from "@/lib/data";
import { createTypedLinks, handInTypedPdf, reopenTypedLink } from "@/lib/typed.functions";
import { linkEmail, linkState, pdfEmail, type LinkState } from "@/lib/typed-answers";
import { printedQuestionText } from "@/lib/marked-papers-layout";
import { optionName, parseOptions } from "@/lib/mcq-options";
import { startTabWork } from "@/lib/tab-work";
import { mergeQuestionRegions } from "@/lib/regions";

/**
 * The Scans tab's "Typed answers": for a student who struggles to write, a link to type the test on a
 * page in RedPen, or a fillable PDF to email that comes back to be uploaded here. Either way the typed
 * paper is marked like a scanned one, without the handwriting step (typed-answers.ts).
 */
export const typedLinksQuery = (assessmentId: string) => queryOptions({
  queryKey: ["typed-links", assessmentId],
  queryFn: async () => {
    const { data, error } = await supabase.from("typed_links").select("student_id, token, opened_at, submitted_at, submitted_via, draft").eq("assessment_id", assessmentId);
    if (error) throw error;
    return data;
  },
  refetchInterval: 30_000,
});

const STATE: Record<LinkState, { label: string; tone: string }> = {
  none: { label: "", tone: "" },
  ready: { label: "Not opened yet", tone: "" },
  opened: { label: "Typing", tone: "border-sky-500 text-sky-700" },
  handed_in: { label: "Handed in", tone: "border-primary text-primary" },
};

interface Props { assessmentId: string; title: string; paper: Paper; students: Student[]; questions: Question[]; regions: Region[] }

export function TypedAnswers({ assessmentId, title, paper, students, questions, regions }: Props) {
  const qc = useQueryClient();
  const { data: links = [] } = useQuery(typedLinksQuery(assessmentId));
  const create = useServerFn(createTypedLinks);
  const reopen = useServerFn(reopenTypedLink);
  const handIn = useServerFn(handInTypedPdf);
  const [adding, setAdding] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const byStudent = useMemo(() => new Map(links.map((l) => [l.student_id, l])), [links]);
  const withLinks = students.filter((s) => byStudent.has(s.id));
  const without = students.filter((s) => !byStudent.has(s.id));
  const refresh = () => qc.invalidateQueries({ queryKey: ["typed-links", assessmentId] });
  const urlFor = (token: string) => `${window.location.origin}/t/${token}`;
  const name = (s: Student) => `${s.first_name} ${s.last_name}`;

  const add = async (studentId: string) => {
    if (!studentId) return;
    setBusy(`add:${studentId}`);
    try { await create({ data: { assessmentId, studentIds: [studentId] } }); await refresh(); setAdding(""); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't make the link."); }
    finally { setBusy(null); }
  };

  const copy = async (s: Student, token: string) => {
    try { await navigator.clipboard.writeText(urlFor(token)); toast.success(`${s.first_name}'s link copied`); }
    catch { toast.error("Couldn't copy. Select the link and copy it yourself."); }
  };

  const mail = (subject: string, body: string) => {
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const pdf = async (s: Student, token: string) => {
    setBusy(`pdf:${s.id}`);
    try {
      let questionPdf: ArrayBuffer | null = null;
      if (paper.question_pdf_path && paper.layout_mode === "template") {
        const { data, error } = await supabase.storage.from("papers").download(paper.question_pdf_path);
        if (error || !data) throw new Error("Couldn't read the question paper.");
        questionPdf = await data.arrayBuffer();
      }
      const { makeTypedPdf } = await import("@/lib/typed-pdf.browser");
      const bytes = await makeTypedPdf({
        questionPdf, title, studentName: name(s), token,
        questions: questions.map((q) => ({ id: q.id, number: q.number, max_marks: q.max_marks, question_text: q.question_text, type: q.type })),
        regions,
        printed: (text) => { const opts = parseOptions(text); const base = printedQuestionText(text); return opts.length ? `${base}\nOptions: ${opts.map(optionName).join("    ")}` : base; },
      });
      const { download } = await import("@/lib/download");
      download(`${title} - ${name(s)} - type your answers.pdf`.replace(/[\\/:*?"<>|]+/g, ""), bytes);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't make the PDF.");
    } finally { setBusy(null); }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    const task = startTabWork(`typed-pdf:${assessmentId}`, "Handing in typed PDFs", `${list.length} file${list.length === 1 ? "" : "s"}`);
    setBusy("upload");
    const { readTypedPdf, readPdfDrawings } = await import("@/lib/typed-pdf.browser");
    // Graph and diagram answers drawn with the PDF viewer's own pen are kept as pictures.
    const graphIds = new Set(questions.filter((q) => q.type === "graph_diagram").map((q) => q.id));
    const graphRegions = paper.question_pdf_path && paper.layout_mode === "template" ? mergeQuestionRegions(regions.filter((r) => graphIds.has(r.question_id))) : [];
    let ok = 0;
    try {
      for (const [i, f] of list.entries()) {
        task.report(`${i + 1} of ${list.length}`, i, list.length);
        try {
          const bytes = await f.arrayBuffer();
          const read = await readTypedPdf(bytes);
          const images = await readPdfDrawings(bytes, graphRegions).catch(() => ({}));
          const r = await handIn({ data: { assessmentId, token: read.token, answers: read.answers, images } });
          const s = students.find((x) => x.id === r.studentId);
          ok++;
          toast.success(`${s ? name(s) : f.name}: ${r.answered} of ${r.questions} answered, now marking`);
        } catch (e) {
          toast.error(`${f.name}: ${e instanceof Error ? e.message : "couldn't be read"}`, { duration: 10_000 });
        }
      }
    } finally {
      task.end();
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
      await refresh();
      if (ok) await qc.invalidateQueries({ queryKey: ["scripts", assessmentId] });
    }
  };

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-medium"><Keyboard className="h-5 w-5" aria-hidden />Typed answers</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        For students who struggle to write. Send a link to type on the test in their browser (handed in straight to marking), or a fillable PDF they type into and email back for you to upload here. Typed papers skip handwriting reading and are marked and get feedback like the others.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={adding} onValueChange={(v) => { setAdding(v); void add(v); }} disabled={!without.length || !!busy}>
          <SelectTrigger className="h-9 w-64"><SelectValue placeholder={without.length ? "Add a student…" : "Every student has a link"} /></SelectTrigger>
          <SelectContent>{without.map((s) => <SelectItem key={s.id} value={s.id}>{name(s)}</SelectItem>)}</SelectContent>
        </Select>
        <input ref={fileInput} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
        <Button variant="outline" disabled={!!busy || !withLinks.length} onClick={() => fileInput.current?.click()}>
          {busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}Upload returned PDFs
        </Button>
      </div>

      {withLinks.length > 0 && (
        <ul className="divide-y rounded-md border">
          {withLinks.map((s) => {
            const l = byStudent.get(s.id)!;
            const state = linkState(l);
            const typed = Object.keys((l.draft ?? {}) as Record<string, unknown>).length;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-2 p-3">
                <span className="min-w-40 flex-1 font-medium">{name(s)}</span>
                <Badge variant="outline" className={STATE[state].tone}>
                  {STATE[state].label}{state === "opened" && typed ? `: ${typed} of ${questions.length}` : ""}{state === "handed_in" && l.submitted_via === "pdf" ? " (PDF)" : ""}
                </Badge>
                {state === "handed_in" ? (
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={async () => {
                    try { await reopen({ data: { assessmentId, studentId: s.id } }); await refresh(); toast.success(`${s.first_name} can hand in again. Their marked paper stays until they do.`); }
                    catch { toast.error("Couldn't reopen the link."); }
                  }}><RotateCcw className="h-4 w-4" />Let them hand in again</Button>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void copy(s, l.token)}><Copy className="h-4 w-4" />Copy link</Button>
                    <Button size="sm" variant="outline" onClick={() => { const m = linkEmail(title, urlFor(l.token), s.first_name); mail(m.subject, m.body); }}><Mail className="h-4 w-4" />Email link</Button>
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void pdf(s, l.token)}>
                      {busy === `pdf:${s.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}Fillable PDF
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { const m = pdfEmail(title, s.first_name); mail(m.subject, m.body); }} title="Opens an email to attach the PDF to"><Mail className="h-4 w-4" />Email for PDF</Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
