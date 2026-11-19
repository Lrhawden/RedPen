import { useSyncExternalStore } from "react";
import { subscribeTabWork, tabTasks, type TabTask } from "@/lib/tab-work";

/** Everything running in this tab now (tab-work.ts). */
export const useTabTasks = (): readonly TabTask[] => useSyncExternalStore(subscribeTabWork, tabTasks, tabTasks);

/** One piece of work, by what it is on, or null when it is not running. */
export const useTabTask = (id: string): TabTask | null => useTabTasks().find((t) => t.id === id) ?? null;
