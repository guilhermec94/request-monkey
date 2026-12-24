export interface ImportSummaryCollection {
  name: string;
  originalName?: string;
  renamed?: boolean;
  requestCount: number;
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
      const reqCount = col?.requestCount ?? 0;
      const reqLabel = `${reqCount} ${reqCount === 1 ? "request" : "requests"}`;
      return isPostmanCollection
        ? `Imported Postman collection "${name}" (${reqLabel}).`
        : `Imported collection "${name}" (${reqLabel}).`;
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
      const reqCount = col?.requestCount ?? 0;
      const envCount = envs.length;
      const reqLabel = `${reqCount} ${reqCount === 1 ? "request" : "requests"}`;
      const envLabel = `${envCount} ${envCount === 1 ? "environment" : "environments"}`;
      return isPostmanCollection
        ? `Imported Postman collection "${name}" (${reqLabel}, ${envLabel}).`
        : `Imported bundle "${name}" (${reqLabel}, ${envLabel}).`;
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
