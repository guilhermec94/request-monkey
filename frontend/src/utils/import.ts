export interface ImportSummaryCollection {
  name: string;
  originalName?: string;
  renamed?: boolean;
  requestCount: number;
  folderCount?: number;
}

export interface ImportSummaryEnvironment {
  name: string;
  originalName?: string;
  renamed?: boolean;
  variableCount: number;
}

export interface ImportSummaryInput {
  type: string;
  sourceFormat?: string;
  collection?: ImportSummaryCollection | null;
  environments?: ImportSummaryEnvironment[] | null;
  warnings?: string[] | null;
}

export function formatCollectionCounts(
  requestCount: number,
  folderCount = 0
): string {
  const reqLabel = `${requestCount} ${requestCount === 1 ? "request" : "requests"}`;
  if (folderCount > 0) {
    const folderLabel = `${folderCount} ${folderCount === 1 ? "folder" : "folders"}`;
    return `${folderLabel}, ${reqLabel}`;
  }
  return reqLabel;
}

/**
 * Formats a concise human-readable headline for a completed import.
 */
export function formatImportSummary(result: ImportSummaryInput): string {
  const col = result.collection ?? null;
  const envs = result.environments ?? [];
  const isPostmanCollection = result.sourceFormat === "postman-v2.1";
  const isPostmanEnvironment = result.sourceFormat === "postman-environment";

  switch (result.type) {
    case "collection": {
      const name = col?.name || "Collection";
      const countsLabel = formatCollectionCounts(
        col?.requestCount ?? 0,
        col?.folderCount ?? 0
      );
      return isPostmanCollection
        ? `Imported Postman collection "${name}" (${countsLabel}).`
        : `Imported collection "${name}" (${countsLabel}).`;
    }
    case "environment": {
      const env = envs[0];
      const name = env?.name || "Environment";
      const varCount = env?.variableCount ?? 0;
      const varLabel = `${varCount} ${varCount === 1 ? "variable" : "variables"}`;
      return isPostmanEnvironment
        ? `Imported Postman environment "${name}" (${varLabel}).`
        : `Imported environment "${name}" (${varLabel}).`;
    }
    case "bundle": {
      const name = col?.name || "Collection";
      const countsLabel = formatCollectionCounts(
        col?.requestCount ?? 0,
        col?.folderCount ?? 0
      );
      const envCount = envs.length;
      const envLabel = `${envCount} ${envCount === 1 ? "environment" : "environments"}`;
      return isPostmanCollection
        ? `Imported Postman collection "${name}" (${countsLabel}, ${envLabel}).`
        : `Imported bundle "${name}" (${countsLabel}, ${envLabel}).`;
    }
    default:
      return "Import completed.";
  }
}

/**
 * Returns non-empty warning messages describing features or items skipped during import.
 */
export function collectImportWarnings(result: ImportSummaryInput): string[] {
  return (result.warnings ?? [])
    .map((warning) => warning.trim())
    .filter((warning) => warning.length > 0);
}

/**
 * Collects human-readable notices for any imported items that were renamed
 * to avoid colliding with existing workspace items.
 */
export function collectImportRenameNotices(
  result: ImportSummaryInput
): string[] {
  const notices: string[] = [];

  if (result.collection?.renamed) {
    const from = result.collection.originalName || result.collection.name;
    notices.push(
      `Collection "${from}" was renamed to "${result.collection.name}" to avoid overwriting an existing collection.`
    );
  }

  for (const env of result.environments ?? []) {
    if (env.renamed) {
      const from = env.originalName || env.name;
      notices.push(
        `Environment "${from}" was renamed to "${env.name}" to avoid overwriting an existing environment.`
      );
    }
  }

  return notices;
}
