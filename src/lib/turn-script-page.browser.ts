/**
 * Browser-only: turning a page of a confirmed paper the right way up from the marking page, then reading
 * and marking that student's paper again. The answer images were cut from the page as it was, so turning
 * the image alone would change nothing the readers see: the student's pages are confirmed again (crops,
 * whole-page halves, answer rows and reading jobs), exactly as the split check does.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Assessment, BatchPage, Paper, PaperPage, Question, Region } from "./data";
import { turnBatchPage } from "./page-cleanup.browser";
import { confirmSplit } from "./split-confirm.browser";

interface Input {
  assessment: Assessment; paper: Paper; questions: Question[]; regions: Region[]; paperPages: PaperPage[];
  scriptId: string; batchPageId: string;
  enqueue: (jobs: { scriptId: string; payload: Record<string, unknown> }[]) => Promise<unknown>;
  onProgress: (msg: string) => void;
}

export async function turnPageAndReadAgain({ assessment, paper, questions, regions, paperPages, scriptId, batchPageId, enqueue, onProgress }: Input) {
  onProgress("Turning the page…");
  const { data: links, error: linkError } = await supabase.from("script_pages").select("batch_page_id").eq("script_id", scriptId);
  if (linkError) throw new Error("Couldn't load this paper's pages.");
  const ids = (links ?? []).map((l) => l.batch_page_id).filter((x): x is string => !!x);
  if (!ids.includes(batchPageId)) throw new Error("This page can't be turned here. Upload the paper again instead.");
  const { data: pages, error } = await supabase.from("batch_pages").select("*").in("id", ids);
  if (error || !pages?.length) throw new Error("Couldn't load this paper's pages.");
  const page = pages.find((p) => p.id === batchPageId)!;
  const { fields } = await turnBatchPage(page, undefined, { byHand: true });
  Object.assign(page, fields);
  const { data: batch } = await supabase.from("batches").select("*").eq("id", page.batch_id).single();
  if (!batch) throw new Error("Couldn't find the upload this page came from.");
  return confirmSplit({ assessment, paper, batch, pages: pages as BatchPage[], questions, regions, paperPages, enqueue, onProgress });
}
