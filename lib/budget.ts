export type BudgetLevel = "ok" | "warning" | "stopped";

export function budgetLevel(spent: number, limit: number | null | undefined, reserved = 0): BudgetLevel {
  if (limit == null || limit <= 0) return "ok";
  if (spent + Math.max(0, reserved) >= limit) return "stopped";
  return spent + Math.max(0, reserved) >= limit * 0.8 ? "warning" : "ok";
}

export function monthStartUtc(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}
