import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { inboundInfo } from "@/lib/inbound.functions";

export function useInboundInfo() {
  const fn = useServerFn(inboundInfo);
  return useQuery({ queryKey: ["inbound_info"], queryFn: () => fn(), staleTime: 10 * 60_000 });
}

/** Refetch batch lists whenever a batch changes (new emailed scans arrive). */
export function useBatchesRealtime(keys: unknown[][]) {
  const qc = useQueryClient();
  const k = JSON.stringify(keys);
  useEffect(() => {
    const ch = supabase.channel(`batches-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "batches" }, () => { for (const key of JSON.parse(k) as unknown[][]) void qc.invalidateQueries({ queryKey: key }); })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [k, qc]);
}

export function InboxAddress({ code }: { code: string }) {
  const { data } = useInboundInfo();
  if (!data?.domain) return <p className="text-sm text-muted-foreground">Scanning by email isn't set up yet. See <Link to="/settings" className="underline">Settings</Link>.</p>;
  const addr = `${code}@${data.domain}`;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Mail className="h-4 w-4 text-muted-foreground" /><span>Or email scans to</span>
      <code className="rounded bg-muted px-2 py-0.5">{addr}</code>
      <Button size="sm" variant="ghost" onClick={async () => { await navigator.clipboard.writeText(addr); toast.success("Address copied."); }}><Copy className="h-4 w-4" />Copy</Button>
    </div>
  );
}

export function NewScanBanner({ onProcess }: { onProcess: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-mark bg-mark-soft p-3 text-sm">
      <Mail className="h-4 w-4" /><span className="font-medium">New scan received from the photocopier</span>
      <Button size="sm" className="ml-auto" onClick={onProcess}>Process now</Button>
    </div>
  );
}
