import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/AppShell";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { profileQuery } from "@/lib/data";
import { useInboundInfo } from "@/components/EmailScans";
import { budgetStatus } from "@/lib/jobs.functions";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — ScanMark" }, { name: "description", content: "Your profile and marking defaults." }, { property: "og:title", content: "Settings — ScanMark" }, { property: "og:description", content: "Your profile and marking defaults." }] }),
  component: Settings,
});

function Settings() {
  const { data: p } = useSuspenseQuery(profileQuery);
  const qc = useQueryClient();
  const getBudget = useServerFn(budgetStatus);
  const { data: monthly } = useQuery({ queryKey: ["monthly-budget"], queryFn: () => getBudget() });
  const [form, setForm] = useState({
    full_name: p.full_name ?? "",
    school_name: p.school_name ?? "",
    default_board: p.default_board,
    default_passes: p.default_passes,
    default_model_profile: p.default_model_profile,
    monthly_credit_limit: p.monthly_credit_limit == null ? "" : String(p.monthly_credit_limit),
    retention_days: String(p.retention_days),
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const days = Math.round(Number(form.retention_days));
    if (!Number.isFinite(days) || days < 1 || days > 3650) { toast.error("Retention must be between 1 and 3650 days."); return; }
    const creditLimit = form.monthly_credit_limit.trim() ? Number(form.monthly_credit_limit) : null;
    if (creditLimit != null && (!Number.isFinite(creditLimit) || creditLimit <= 0)) { toast.error("Monthly spend limit must be greater than zero."); return; }
    setBusy(true);
    const { error } = await supabase.from("profiles").update({
      full_name: form.full_name.trim(),
      school_name: form.school_name.trim(),
      default_board: form.default_board,
      default_passes: form.default_passes,
      default_model_profile: form.default_model_profile,
      monthly_credit_limit: creditLimit,
      retention_days: days,
    }).eq("id", p.id);
    setBusy(false);
    if (error) { toast.error("Couldn't save settings."); return; }
    toast.success("Settings saved");
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["monthly-budget"] });
  }

  return (
    <>
      <PageHeader title="Settings" description="Read how student data is handled on the privacy page." />
      <p className="-mt-4 mb-6 text-sm"><a href="/privacy" className="underline underline-offset-4">Privacy and DPIA summary</a></p>
      <form onSubmit={save} className="grid max-w-2xl gap-6">
        <section className="paper grid gap-4 p-6">
          <h2 className="text-lg font-medium">Profile</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="fn">Full name</Label><Input id="fn" required value={form.full_name} onChange={(e) => set("full_name")(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label htmlFor="sn">School</Label><Input id="sn" required value={form.school_name} onChange={(e) => set("school_name")(e.target.value)} /></div>
          </div>
        </section>
        <section className="paper grid gap-5 p-6">
          <h2 className="text-lg font-medium">Marking defaults</h2>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label>Default exam board</Label>
            <Select value={form.default_board} onValueChange={set("default_board")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["AQA", "Edexcel", "OCR"].map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Default model profile</Label>
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
              {[{ v: "economy", l: "Economy", d: "Lower-cost models and selective second reads." }, { v: "premium", l: "Premium", d: "Current premium models and two readers throughout." }].map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={form.default_model_profile === o.v} onClick={() => set("default_model_profile")(o.v)} className={cn("rounded-lg border p-3 text-left", form.default_model_profile === o.v ? "border-primary bg-accent ring-1 ring-primary" : "bg-card hover:border-ring")}><p className="font-medium">{o.l}</p><p className="mt-1 text-xs text-muted-foreground">{o.d}</p></button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <Label>Default marking mode</Label>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
              {[
                { v: "standard", l: "Standard", d: "Strict and Meaning; Sceptic only when they disagree or are unsure." },
                { v: "thorough", l: "Thorough", d: "Several independent passes on every answer. Best accuracy." },
                { v: "quick", l: "Quick", d: "Fewer passes. Faster, with more answers flagged for you." },
              ].map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={form.default_passes === o.v} onClick={() => set("default_passes")(o.v)}
                  className={cn("rounded-lg border p-3 text-left transition-colors", form.default_passes === o.v ? "border-primary bg-accent ring-1 ring-primary" : "bg-card hover:border-ring")}>
                  <p className="font-medium">{o.l}</p><p className="mt-1 text-xs text-muted-foreground">{o.d}</p>
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="mcl">Monthly AI spend limit in US$ (optional)</Label>
            <Input id="mcl" type="number" min={1} step="any" value={form.monthly_credit_limit} onChange={(e) => set("monthly_credit_limit")(e.target.value)} placeholder="No limit" />
            <p className="text-xs text-muted-foreground">Warning at 80%; new marking calls pause at 100%. Calls already running may finish.</p>
            {monthly && <p className={`text-sm ${monthly.level === "stopped" ? "text-destructive" : monthly.level === "warning" ? "text-mark" : "text-muted-foreground"}`}>US${monthly.spent.toFixed(3)} estimated AI spend this month{monthly.limit == null ? "; no limit set" : ` of US$${monthly.limit}`}.</p>}
          </div>
          <div className="grid gap-1.5 sm:max-w-xs">
            <Label htmlFor="rd">Keep scans for (days)</Label>
            <Input id="rd" type="number" min={1} max={3650} value={form.retention_days} onChange={(e) => set("retention_days")(e.target.value)} />
            <p className="text-xs text-muted-foreground">Scanned scripts are deleted after this many days.</p>
          </div>
        </section>
        <div><Button disabled={busy}>Save settings</Button></div>
      </form>
      <ScanByEmail id={p.id} domains={p.allowed_sender_domains} />
    </>
  );
}

function ScanByEmail({ id, domains }: { id: string; domains: string[] }) {
  const qc = useQueryClient();
  const { data: info } = useInboundInfo();
  const [list, setList] = useState(domains);
  const [draft, setDraft] = useState("");
  const webhook = typeof window !== "undefined" ? `${window.location.origin}/api/public/inbound-scan?token=YOUR_TOKEN` : "";
  async function save(next: string[]) {
    setList(next);
    const { error } = await supabase.from("profiles").update({ allowed_sender_domains: next }).eq("id", id);
    if (error) { toast.error("Couldn't save the domains."); setList(list); return; }
    qc.invalidateQueries({ queryKey: ["profile"] });
  }
  function add(e: React.FormEvent) {
    e.preventDefault();
    const d = draft.trim().toLowerCase().replace(/^.*@/, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { toast.error("Enter a domain like school.org.uk"); return; }
    if (!list.includes(d)) void save([...list, d]);
    setDraft("");
  }
  return (
    <section id="scan-by-email" className="paper mt-6 grid max-w-2xl gap-5 p-6">
      <h2 className="text-lg font-medium">Scan by email</h2>
      <p className="text-sm text-muted-foreground">Each assessment has its own email address. Send scans there from the photocopier and they appear on the assessment, ready to process.</p>
      <div className="grid gap-2">
        <h3 className="font-medium">Who can send scans</h3>
        <p className="text-sm text-muted-foreground">Your own sign-in email always works. Add your school's email domain so the photocopier can send too. Emails from anyone else are turned away.</p>
        <div className="flex flex-wrap gap-2">
          {list.map((d) => (
            <span key={d} className="inline-flex items-center gap-1 rounded-full border bg-card px-3 py-1 text-sm">{d}
              <button type="button" aria-label={`Remove ${d}`} className="text-muted-foreground hover:text-foreground" onClick={() => save(list.filter((x) => x !== d))}>×</button>
            </span>
          ))}
          {!list.length && <span className="text-sm text-muted-foreground">No extra domains yet.</span>}
        </div>
        <form onSubmit={add} className="flex gap-2 sm:max-w-sm"><Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="school.org.uk" aria-label="Allowed domain" /><Button variant="outline">Add</Button></form>
      </div>
      <div className="grid gap-2 text-sm">
        <h3 className="font-medium">Photocopier tips</h3>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Scan at 300 dpi in greyscale, as a PDF.</li>
          <li>Scan the whole class set in one go, with cover sheets on top of each script.</li>
          <li>If the copier only emails school addresses, scan to your own school email and forward it.</li>
        </ul>
      </div>
      <div className="grid gap-2 text-sm">
        <h3 className="font-medium">Setting up (for your IT team)</h3>
        <p className="text-muted-foreground">Status: {info?.domain && info.tokenSet ? `ready, receiving at *@${info.domain}` : "not set up yet"}.</p>
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>In Postmark, create an inbound server and set its inbound domain to a subdomain such as scans.yourschool.org.uk.</li>
          <li>Add an MX record for that subdomain pointing to <code>inbound.postmarkapp.com</code> (priority 10).</li>
          <li>Set the inbound webhook URL to <code className="break-all">{webhook}</code>, replacing YOUR_TOKEN with the inbound token saved for ScanMark.</li>
        </ol>
      </div>
    </section>
  );
}
