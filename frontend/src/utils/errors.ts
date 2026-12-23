export function extractErrorMessage(
  err: unknown,
  fallback = "An unexpected error occurred."
): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === "string" && err.trim() !== "") {
    return err;
  }
  return fallback;
}

export function isDialogCancelledError(err: unknown): boolean {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = message.toLowerCase();
  return (
    lower.includes("cancelled by user") ||
    lower.includes("canceled by user") ||
    lower.includes("user cancelled") ||
    lower.includes("user canceled")
  );
}
