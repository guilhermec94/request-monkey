export const APP_TITLE = "Request Monkey";

export interface WindowTitleInput {
  activeRequestName: string | null;
  isDirty: boolean;
}

/**
 * Formats the native window title (and document.title) based on the currently
 * open request and unsaved-changes state.
 */
export function formatWindowTitle({
  activeRequestName,
  isDirty,
}: WindowTitleInput): string {
  const trimmedName = activeRequestName?.trim() ?? "";
  if (trimmedName !== "") {
    return isDirty
      ? `• ${trimmedName} — ${APP_TITLE}`
      : `${trimmedName} — ${APP_TITLE}`;
  }
  if (isDirty) {
    return `• Unsaved Request — ${APP_TITLE}`;
  }
  return APP_TITLE;
}
