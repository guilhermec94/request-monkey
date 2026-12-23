export type ExportMode = "collection" | "environment" | "bundle";

export interface ExportSummaryInput {
  type: string;
  collectionName?: string;
  environmentName?: string;
  requestCount?: number;
  environmentCount?: number;
}

const WINDOWS_RESERVED_NAMES = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
]);

const MAX_SEGMENT_LENGTH = 80;

/**
 * Converts a collection or environment display name into a cross-platform-safe filename stem.
 */
export function sanitizeFilenameSegment(
  name: string,
  fallback = "export"
): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, MAX_SEGMENT_LENGTH)
    .replace(/^[-.]+|[-.]+$/g, "");

  if (cleaned === "" || WINDOWS_RESERVED_NAMES.has(cleaned)) {
    return fallback;
  }
  return cleaned;
}

/**
 * Builds the default filename pre-filled in the native save dialog for a RequestMonkey export.
 */
export function buildSuggestedExportFilename(
  mode: ExportMode,
  name: string
): string {
  const stem = sanitizeFilenameSegment(name, mode);
  return `${stem}.${mode}.json`;
}

/**
 * Formats a concise human-readable confirmation summary for a completed export.
 */
export function formatExportSummary(result: ExportSummaryInput): string {
  const reqCount = result.requestCount ?? 0;
  const envCount = result.environmentCount ?? 0;
  const reqLabel = `${reqCount} ${reqCount === 1 ? "request" : "requests"}`;
  const envLabel = `${envCount} ${envCount === 1 ? "environment" : "environments"}`;

  switch (result.type) {
    case "collection":
      return `Exported collection "${result.collectionName || "Collection"}" (${reqLabel}).`;
    case "environment":
      return `Exported environment "${result.environmentName || "Environment"}".`;
    case "bundle":
      return `Exported bundle "${result.collectionName || "Collection"}" (${reqLabel}, ${envLabel}).`;
    default:
      return "Export completed.";
  }
}
