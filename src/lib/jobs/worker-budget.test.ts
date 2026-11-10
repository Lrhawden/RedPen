import { describe, expect, it } from "vitest";
import { runOne } from "./worker.server";
import { BudgetPausedError, BUDGET_MESSAGE } from "../budget.server";
import { AiTruncatedError } from "../ai/call-model.server";
import type { AiJob } from "./types";
import type { JobContext } from "./types";

type Operation = { table: string; values: Record<string, unknown>; filters: [string, unknown][]; inFilters: [string, unknown][] };

function mockAdmin() {
  const operations: Operation[] = [];
  const admin = {
    from(table: string) {
      return {
        update(values: Record<string, unknown>) {
          const operation: Operation = { table, values, filters: [], inFilters: [] };
          operations.push(operation);
          const builder = {
            eq(column: string, value: unknown) { operation.filters.push([column, value]); return builder; },
            in(column: string, value: unknown[]) { operation.inFilters.push([column, value]); return builder; },
            then(resolve: (value: { error: null }) => unknown) { return Promise.resolve({ error: null as null }).then(resolve); },
          };
          return builder;
        },
      };
    },
  } as unknown as JobContext["admin"];
  return { admin, operations };
}

const job = {
  id: "job-1", teacher_id: "teacher-1", script_id: "script-1", kind: "mark_script", attempts: 1,
} as AiJob;

describe("worker error isolation", () => {
  it("fails only that teacher's queued marking jobs and keeps the run going", async () => {
    const { admin, operations } = mockAdmin();
    const result = await runOne(admin, job, async () => { throw new BudgetPausedError(); });
    expect(result).toBe("retry");
    const queuedUpdate = operations.find((op) => op.table === "ai_jobs" && op.filters.some(([key, value]) => key === "teacher_id" && value === "teacher-1"));
    expect(queuedUpdate?.values).toMatchObject({ status: "failed", error: BUDGET_MESSAGE });
    expect(queuedUpdate?.filters).toContainEqual(["status", "queued"]);
    expect(queuedUpdate?.inFilters).toContainEqual(["kind", ["mark_script", "referee", "feedback"]]);
    expect(operations.some((op) => op.table === "system_state")).toBe(false);
  });

  it("fails a job at once when its reply was cut off twice, without queueing it again", async () => {
    const { admin, operations } = mockAdmin();
    const result = await runOne(admin, job, async () => { throw new AiTruncatedError("cut off"); });
    expect(result).toBe("retry");
    expect(operations.find((op) => op.table === "ai_jobs")?.values).toMatchObject({ status: "failed" });
  });
});
