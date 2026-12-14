import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, type Student } from "@/lib/data";
import { formatReadingAge, parseReadingAge } from "@/lib/reading-age";
import { useFieldGuide } from "@/hooks/use-field-guide";

export function StudentDialog({ open, onOpenChange, classId, initial }: { open: boolean; onOpenChange: (o: boolean) => void; classId: string; initial?: Student | null }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ first: "", last: "", cand: "", reading: "" });
  const [busy, setBusy] = useState(false);
  // A new student is filled in one field at a time: the next one glows, then Add student.
  const guide = useFieldGuide([
    { key: "first", done: !!f.first.trim(), required: true },
    { key: "last", done: !!f.last.trim(), required: true },
    { key: "cand", done: !!f.cand.trim() },
    { key: "reading", done: !!f.reading.trim() },
  ], !initial);
  const { reset } = guide;
  useEffect(() => {
    if (open) reset();
    if (open) setF({ first: initial?.first_name ?? "", last: initial?.last_name ?? "", cand: initial?.candidate_number ?? "", reading: formatReadingAge(initial?.reading_age) });
  }, [open, initial, reset]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const reading_age = parseReadingAge(f.reading);
    if (f.reading.trim() && reading_age == null) { toast.error("Enter a reading age between 5 and 18, such as 9y 6m or 9.5."); return; }
    setBusy(true);
    const v = { first_name: f.first.trim(), last_name: f.last.trim(), candidate_number: f.cand.trim() || null, reading_age };
    const { error } = initial
      ? await supabase.from("students").update(v).eq("id", initial.id)
      : await supabase.from("students").insert({ ...v, class_id: classId, teacher_id: await currentUserId() });
    setBusy(false);
    if (error) { toast.error("Couldn't save the student."); return; }
    qc.invalidateQueries({ queryKey: ["students", classId] });
    qc.invalidateQueries({ queryKey: ["classes"] });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle className="font-display text-2xl font-medium">{initial ? "Edit student" : "Add student"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="sf">First name</Label><Input id="sf" required className={guide.glow("first")} {...guide.track("first")} value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sl">Last name</Label><Input id="sl" required className={guide.glow("last")} {...guide.track("last")} value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="sc">Candidate number <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="sc" className={guide.glow("cand")} {...guide.track("cand")} value={f.cand} onChange={(e) => setF({ ...f, cand: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="sra">Reading age <span className="font-normal text-muted-foreground">(optional, overrides the class's)</span></Label><Input id="sra" placeholder="e.g. 9y 6m" className={guide.glow("reading")} {...guide.track("reading")} value={f.reading} onChange={(e) => setF({ ...f, reading: e.target.value })} /></div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button className={guide.glow("submit")} disabled={busy || !f.first.trim() || !f.last.trim()}>{initial ? "Save" : "Add student"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
