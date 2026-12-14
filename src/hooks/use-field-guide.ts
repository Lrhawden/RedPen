import { useCallback, useState } from "react";
import { nextField } from "@/lib/workflow";

/**
 * Walks a teacher through a form one field at a time: the next field to fill glows, then the form's main button
 * (key "submit"). Give each field's focus and blur handlers from `track(i)`, so leaving an optional field empty moves the
 * glow on. `reset` when the form opens again. Off when `active` is false (editing an existing record).
 */
export function useFieldGuide<K extends string>(steps: { key: K; done: boolean; required?: boolean }[], active = true) {
  const [furthest, setFurthest] = useState(0);
  const current: K | "submit" | null = active ? nextField(steps, furthest) ?? "submit" : null;
  const reset = useCallback(() => setFurthest(0), []);
  const track = (key: K) => {
    const i = steps.findIndex((s) => s.key === key);
    return {
      onFocus: () => setFurthest((f) => Math.max(f, i)),
      onBlur: () => setFurthest((f) => Math.max(f, i + 1)),
    };
  };
  /** The glow class for a field (or "submit"), empty when it is not next. */
  const glow = (key: K | "submit") => (current === key ? "glow" : "");
  return { current, glow, track, reset };
}
