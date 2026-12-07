export function assertAppAdmin(isAdmin: boolean | null, lookupFailed = false): void {
  if (lookupFailed || isAdmin !== true) {
    throw new Error("RedPen is currently limited to administrator accounts");
  }
}
