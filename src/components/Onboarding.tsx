import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/Logo";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "@/lib/data";

export function Onboarding({ profile }: { profile: Profile }) {
  const qc = useQueryClient();
  const [name, setName] = useState(profile.full_name ?? "");
  const [school, setSchool] = useState(profile.school_name ?? "");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: name.trim(), school_name: school.trim() })
      .eq("id", profile.id);
    setBusy(false);
    if (error) { toast.error("Couldn't save. Please try again."); return; }
    await qc.invalidateQueries({ queryKey: ["profile"] });
  }
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center"><Logo /></div>
        <form onSubmit={submit} className="paper grid gap-5 p-6 sm:p-8">
          <div>
            <h1 className="text-2xl font-medium">Welcome to Test-Marking</h1>
            <p className="mt-1 text-sm text-muted-foreground">Two quick details and you're ready.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fn">Your full name</Label>
            <Input id="fn" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sn">School name</Label>
            <Input id="sn" required value={school} onChange={(e) => setSchool(e.target.value)} />
          </div>
          <Button disabled={busy || !name.trim() || !school.trim()}>Continue</Button>
        </form>
      </div>
    </div>
  );
}
