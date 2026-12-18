import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { startCheckout } from "@/lib/billing.functions";
import { PAYMENT_NEEDED } from "@/lib/billing";

/**
 * A re-mark refused because this class's free re-marks are used up (billing.ts) shows a toast with a Pay button,
 * which opens Stripe Checkout for those papers' pages. Back on the assessment page, the teacher presses re-mark again.
 * Returns true when the error was that one, so the caller shows nothing more.
 */
export function usePayForRemark() {
  const checkout = useServerFn(startCheckout);
  return (error: unknown, assessmentId: string, studentIds: (string | null | undefined)[]): boolean => {
    if (!(error instanceof Error) || error.message !== PAYMENT_NEEDED) return false;
    const ids = [...new Set(studentIds.filter((x): x is string => !!x))];
    toast.error("This class's free re-marks are used up. Re-marking is 2p a page.", {
      duration: 15000,
      action: ids.length ? { label: "Pay", onClick: () => {
        void checkout({ data: { assessmentId, papers: ids.map((studentId) => ({ studentId })) } })
          .then(({ url }) => { if (url) window.location.assign(url); else toast.success("Already paid for. Press re-mark again."); })
          .catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't start the payment."));
      } } : undefined,
    });
    return true;
  };
}
