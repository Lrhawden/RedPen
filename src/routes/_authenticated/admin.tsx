import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { profileQuery } from "@/lib/data";
import { adminAccounts, adminQuality, adminRetryJob, adminUsage, adminWorkerRuns } from "@/lib/admin.functions";
import { kickWorker } from "@/lib/jobs.functions";
import { monthlySpendCsv, type UsageGroup } from "@/lib/admin-stats";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Admin — Test-Marking" }, { name: "description", content: "AI usage, failed jobs, worker runs and marking quality." }, { property: "og:title", content: "Admin — Test-Marking" }, { property: "og:description", content: "AI usage, failed jobs, worker runs and marking quality." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  // Hides the page from non-admins; the server functions enforce it independently.
  beforeLoad: async ({ context }) => {
    const p = await context.queryClient.ensureQueryData(profileQuery);
    if (!p.is_admin) throw redirect({ to: "/dashboard" });
  },
  component: AdminPage,
});

function UsageTable({ title, rows }: { title: string; rows: UsageGroup[] }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-medium">{title}</h2>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-left text-muted-foreground"><th className="p-2">Name</th><th className="p-2">Calls</th><th className="p-2">Failed</th><th className="p-2">Tokens</th><th className="p-2">Estimated cost (US$)</th><th className="p-2">Cache hit</th><th className="p-2">Avg time</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key} className="border-t"><td className="p-2">{r.key}</td><td className="p-2">{r.calls}</td><td className="p-2">{r.failed}</td><td className="p-2">{r.tokens.toLocaleString("en-GB")}</td><td className="p-2">{r.knownUsd ? `${r.cost.toFixed(4)}${r.knownUsd < r.calls ? " (partial)" : ""}` : "Unknown"}</td><td className="p-2">{r.cacheHitPct == null ? "–" : `${r.cacheHitPct}%`}</td><td className="p-2">{(r.avgLatencyMs / 1000).toFixed(1)} s</td></tr>)}
            {!rows.length && <tr><td colSpan={8} className="p-3 text-muted-foreground">No AI calls in the last 90 days.</td></tr>}</tbody>
        </table>
      </div>
    </section>
  );
}

const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "Never");
const usd = (n: number) => `$${n.toFixed(2)}`;

function AccountsTab() {
  const fn = useServerFn(adminAccounts);
  const q = useQuery({ queryKey: ["admin_accounts"], queryFn: () => fn() });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">{q.error instanceof Error ? q.error.message : "Couldn't load accounts."}</p>;
  const { accounts, months } = q.data;
  const total = (k: "spend_this_month" | "spend_last_month" | "spend_total") => accounts.reduce((n, a) => n + a[k], 0);
  const download = () => {
    const href = URL.createObjectURL(new Blob([monthlySpendCsv(accounts, months)], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href, download: `Spend by account ${new Date().toISOString().slice(0, 10)}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground">Every account, when it signed in and what its AI requests cost. Spend is estimated from Anthropic list prices (US$); hosting is not included.</p>
        <Button size="sm" variant="outline" className="ml-auto" onClick={download} disabled={!months.length}><Download className="h-4 w-4" />Spend by month (CSV)</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm tabular-nums">
          <thead><tr className="text-left text-muted-foreground">{["Name", "Email", "Joined", "Last sign-in", "Sign-ins (30 days)", "Sign-ins (all)", "This month", "Last month", "All time", "AI calls"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>
            {accounts.map((a) => <tr key={a.user_id} className="border-t"><td className="p-2">{a.full_name ?? "Unnamed"}{a.school_name && <span className="block text-xs text-muted-foreground">{a.school_name}</span>}</td><td className="p-2">{a.email}</td><td className="whitespace-nowrap p-2">{when(a.joined_at)}</td><td className="whitespace-nowrap p-2">{when(a.last_sign_in_at)}</td><td className="p-2">{a.sign_ins_30d}</td><td className="p-2">{a.sign_ins_total}</td><td className="p-2">{usd(a.spend_this_month)}</td><td className="p-2">{usd(a.spend_last_month)}</td><td className="p-2">{usd(a.spend_total)}</td><td className="p-2">{a.ai_calls_total}</td></tr>)}
            {accounts.length > 0 && <tr className="border-t font-medium"><td className="p-2" colSpan={6}>Total</td><td className="p-2">{usd(total("spend_this_month"))}</td><td className="p-2">{usd(total("spend_last_month"))}</td><td className="p-2">{usd(total("spend_total"))}</td><td className="p-2">{accounts.reduce((n, a) => n + a.ai_calls_total, 0)}</td></tr>}
            {!accounts.length && <tr><td colSpan={10} className="p-3 text-muted-foreground">No accounts.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Sign-ins are counted from when migration 0026 was run, plus any sessions still open then; the last sign-in also uses Supabase's own record. Deleting an account removes its sign-ins and AI usage records.</p>
    </section>
  );
}

function AdminPage() {
  const qc = useQueryClient();
  const usageFn = useServerFn(adminUsage), qualityFn = useServerFn(adminQuality), retry = useServerFn(adminRetryJob), kick = useServerFn(kickWorker);
  const usage = useQuery({ queryKey: ["admin_usage"], queryFn: () => usageFn() });
  const quality = useQuery({ queryKey: ["admin_quality"], queryFn: () => qualityFn() });
  const runsFn = useServerFn(adminWorkerRuns);
  const runs = useQuery({ queryKey: ["admin_worker_runs"], queryFn: () => runsFn(), refetchInterval: 15000 });
  const f = (p: number | null | undefined) => (p == null ? "–" : `${p}%`);
  return (
    <>
      <PageHeader title="Admin" description="Last 90 days of AI usage across all teachers." />
      <Tabs defaultValue="usage">
        <TabsList className="mb-4"><TabsTrigger value="usage">Usage</TabsTrigger><TabsTrigger value="accounts">Accounts</TabsTrigger><TabsTrigger value="failed">Failed jobs</TabsTrigger><TabsTrigger value="quality">Quality</TabsTrigger><TabsTrigger value="runs">Worker runs</TabsTrigger></TabsList>
        <TabsContent value="usage" className="grid gap-6">
          {usage.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : usage.error ? <p className="text-sm text-destructive">Couldn't load usage.</p> : usage.data && (<>
            <UsageTable title="By model" rows={usage.data.byModel} />
            <UsageTable title="By teacher" rows={usage.data.byTeacher} />
            <UsageTable title="By assessment" rows={usage.data.byAssessment} />
          </>)}
        </TabsContent>
        <TabsContent value="accounts"><AccountsTab /></TabsContent>
        <TabsContent value="failed">
          <ul className="grid gap-2">
            {(usage.data?.failed ?? []).map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm">
                <span className="font-medium">{j.kind.replace("_", " ")}</span>{j.status === "parked" && <span className="rounded border px-1.5 text-xs">Parked</span>}<span className="text-muted-foreground">{j.teacher}</span>
                <span className="text-destructive">{j.error}</span>
                <Button size="sm" variant="outline" className="ml-auto" onClick={async () => {
                  try { await retry({ data: { jobId: j.id } }); void kick().catch(() => {}); toast.success("Job queued again."); qc.invalidateQueries({ queryKey: ["admin_usage"] }); }
                  catch { toast.error("Couldn't retry."); }
                }}><RotateCcw className="h-4 w-4" />Retry</Button>
              </li>
            ))}
            {usage.data && !usage.data.failed.length && <p className="text-sm text-muted-foreground">No failed or parked jobs.</p>}
          </ul>
        </TabsContent>
        <TabsContent value="runs">
          <h2 className="mb-3 text-lg font-medium">Last 20 worker runs</h2>
          {runs.error ? <p className="text-destructive">Couldn't load worker runs.</p> : <div className="overflow-x-auto border"><table className="w-full text-sm tabular-nums">
            <thead><tr className="text-left text-muted-foreground">{["Started", "Ended", "Depth", "Processed", "Chained", "Outcome"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
            <tbody>{(runs.data ?? []).map((r) => <tr key={r.id} className="border-t"><td className="whitespace-nowrap p-2">{new Date(r.started_at).toLocaleString("en-GB")}</td><td className="whitespace-nowrap p-2">{r.ended_at ? new Date(r.ended_at).toLocaleString("en-GB") : "—"}</td><td className="p-2">{r.depth}</td><td className="p-2">{r.processed}</td><td className="p-2">{r.chained ? "Yes" : "No"}</td><td className="p-2">{!r.ended_at && Date.now() - Date.parse(r.started_at) > 180000 ? <span className="text-destructive">Killed — no completion after 3 minutes</span> : r.outcome.replaceAll("_", " ")}</td></tr>)}
              {runs.data?.length === 0 && <tr><td colSpan={6} className="p-3 text-muted-foreground">No worker runs yet.</td></tr>}
            </tbody></table></div>}
        </TabsContent>
        <TabsContent value="quality" className="grid gap-4">
          <p className="text-sm text-muted-foreground">Anonymised: no student or teacher names.</p>
          {quality.data && (<>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {[["Answers marked", String(quality.data.answers)], ["Refereed", f(quality.data.refereedPct)], ["Flagged for checking", f(quality.data.flaggedPct)], ["Readings corrected by teachers", f(quality.data.readerErrorPct)], ["Marks changed by teachers", f(quality.data.markerErrorPct)], ["Saved pilot reports", String(quality.data.pilotReports)]].map(([k, v]) => (
                <div key={k} className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">{k}</dt><dd className="font-display text-2xl">{v}</dd></div>
              ))}
            </dl>
            <h2 className="text-lg font-medium">Pilot agreement by question type</h2>
            {quality.data.agreementByType.length ? <ul className="grid gap-1 text-sm">{quality.data.agreementByType.map((t) => <li key={t.type} className="flex justify-between rounded-md border bg-card p-2"><span>{t.type.replace("_", " ")}</span><span className="tabular-nums">{f(t.exactPct)} exact ({t.compared})</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No pilot reports saved yet.</p>}
          </>)}
        </TabsContent>
      </Tabs>
    </>
  );
}
