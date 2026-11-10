import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { currentUserId, type Student } from "@/lib/data";

export function StudentDialog({ open, onOpenChange, classId, initial }: { open: boolean; onOpenChange: (o: boolean) => void; classId: string; initial?: Student | null }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ first: "", last: "", cand: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setF({ first: initial?.first_name ?? "", last: initial?.last_name ?? "", cand: initial?.candidate_number ?? "" });
  }, [open, initial]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const v = { first_name: f.first.trim(), last_name: f.last.trim(), candidate_number: f.cand.trim() || null };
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
            <div className="grid gap-1.5"><Label htmlFor="sf">First name</Label><Input id="sf" required value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sl">Last name</Label><Input id="sl" required value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} /></div>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="sc">Candidate number <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="sc" value={f.cand} onChange={(e) => setF({ ...f, cand: e.target.value })} /></div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button disabled={busy || !f.first.trim() || !f.last.trim()}>{initial ? "Save" : "Add student"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
