import type { PaperLevel } from "../paper-level";
import type { Admin } from "./types";

/**
 * A paper's key stage and reading age (migration 0029). Read on their own and never required: on a database
 * that has not had the migration run yet, the paper is simply written for as GCSE with no reading age.
 */
export async function paperLevelColumns(admin: Admin, paperId: string): Promise<Pick<PaperLevel, "key_stage" | "reading_age">> {
  const { data, error } = await admin.from("papers").select("key_stage, reading_age").eq("id", paperId).maybeSingle();
  return error || !data ? {} : { key_stage: data.key_stage, reading_age: data.reading_age };
}
