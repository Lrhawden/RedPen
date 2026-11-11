export function assertAppAdmin(isAdmin: boolean | null, lookupFailed = false): void {
  if (lookupFailed || isAdmin !== true) {
    throw new Error("Test-Marking is currently limited to administrator accounts");
  }
}
