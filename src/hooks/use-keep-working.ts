import { useEffect } from "react";
import { useBlocker } from "@tanstack/react-router";

/**
 * While work that runs in this browser tab is going on, have the browser warn before the tab is closed
 * or refreshed, and keep the screen awake so the computer does not sleep part-way. Switching to another
 * browser tab is fine: the work carries on.
 *
 * Going to another page of the app is not stopped: the work carries on there too, and the bar at the
 * foot of every page says what is still running (TabWorkBar). Asking "leave this page?" at every link
 * taught nothing, since staying on the page was never what mattered; keeping the tab open is.
 * Marking itself runs on the server and needs none of this.
 */
export function useKeepWorking(active: boolean) {
  useBlocker({ shouldBlockFn: () => false, enableBeforeUnload: active, disabled: !active });
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const take = async () => {
      try {
        if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
        lock = await navigator.wakeLock.request("screen");
        if (stopped) void lock.release().catch(() => undefined);
      } catch { /* Not allowed here (battery saver, an older browser): the work still carries on. */ }
    };
    void take();
    // The browser drops the lock when the tab is hidden; take it again on return.
    const onVisible = () => { if (!stopped) void take(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
