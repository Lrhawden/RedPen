export function assertAppAdmin(isAdmin: boolean | null, lookupFailed = false): void {
  if (lookupFailed || isAdmin !== true) {
    throw new Error("ScanMark is currently limited to administrator accounts");
  }
}
