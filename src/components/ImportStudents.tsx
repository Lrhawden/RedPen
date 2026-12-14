import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, type Student } from "@/lib/data";
import { nameKey, parseStudents } from "@/lib/student-csv";
import { formatReadingAge } from "@/lib/reading-age";
import { cn } from "@/lib/utils";

export function ImportStudents({ open, onOpenChange, classId, existing }: { open: boolean; onOpenChange: (o: boolean) => void; classId: string; existing: Student[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [step, setStep] = useState<"input" | "preview">("input");
  const [skipDupes, setSkipDupes] = useState(true);
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => parseStudents(text, existing.map((s) => nameKey(s.first_name, s.last_name))), [text, existing]);
  const valid = parsed.rows.filter((r) => !r.error && !(skipDupes && r.duplicate));
  const dupes = parsed.rows.filter((r) => r.duplicate).length;
  const errors = parsed.rows.filter((r) => r.error).length;

  function close(o: boolean) {
    if (!o) { setText(""); setStep("input"); }
    onOpenChange(o);
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    setText(await f.text());
    setStep("preview");
  }

  async function save() {
    setBusy(true);
    const teacher_id = await currentUserId();
    const { error } = await supabase.from("students").insert(
      valid.map((r) => ({ teacher_id, class_id: classId, first_name: r.first_name, last_name: r.last_name, candidate_number: r.candidate_number, reading_age: r.reading_age })),
    );
    setBusy(false);
    if (error) { toast.error("Couldn't add students."); return; }
    toast.success(`Added ${valid.length} student${valid.length === 1 ? "" : "s"}`);
    qc.invalidateQueries({ queryKey: ["students", classId] });
    qc.invalidateQueries({ queryKey: ["classes"] });
    close(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle className="font-display text-2xl font-medium">Import students</DialogTitle></DialogHeader>
        {step === "input" ? (
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">Paste from a spreadsheet or upload a CSV. Columns: first name, last name, and optionally candidate number and reading age (such as 9y 6m or 9.5). A header row is fine.</p>
            <Textarea rows={10} className={cn("font-mono text-sm", !text.trim() && "glow")} placeholder={"Amy,Khan,4021,9y 6m\nBen,Okafor,4022,11y"} value={text} onChange={(e) => setText(e.target.value)} />
            <DialogFooter className="sm:justify-between">
              <label className="cursor-pointer text-sm font-medium text-primary">
                Upload a CSV file
                <input type="file" accept=".csv,.txt,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <Button className={cn(text.trim() && "glow")} disabled={!text.trim()} onClick={() => setStep("preview")}>Preview</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} found{parsed.headerDetected ? ", header row skipped" : ""}.
              {dupes > 0 && ` ${dupes} possible duplicate${dupes === 1 ? "" : "s"}.`}
              {errors > 0 && ` ${errors} row${errors === 1 ? "" : "s"} can't be imported.`}
            </p>
            <div className="max-h-72 overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr><th className="px-3 py-2">First name</th><th className="px-3 py-2">Last name</th><th className="px-3 py-2">Candidate no.</th><th className="px-3 py-2">Reading age</th><th className="px-3 py-2"></th></tr>
                </thead>
                <tbody>
                  {parsed.rows.map((r) => (
                    <tr key={r.line} className="border-t">
                      <td className="px-3 py-1.5">{r.first_name}</td>
                      <td className="px-3 py-1.5">{r.last_name}</td>
                      <td className="px-3 py-1.5">{r.candidate_number}</td>
                      <td className="px-3 py-1.5">{formatReadingAge(r.reading_age)}</td>
                      <td className="px-3 py-1.5 text-xs">
                        {r.error ? <span className="text-destructive">{r.error}</span> : r.duplicate ? <span className="text-mark">Duplicate</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dupes > 0 && (
              <div className="flex items-center gap-2">
                <Checkbox id="sd" checked={skipDupes} onCheckedChange={(v) => setSkipDupes(v === true)} />
                <Label htmlFor="sd" className="font-normal">Skip duplicates</Label>
              </div>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setStep("input")}>Back</Button>
              <Button className="glow" disabled={busy || valid.length === 0} onClick={save}>Add {valid.length} student{valid.length === 1 ? "" : "s"}</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
