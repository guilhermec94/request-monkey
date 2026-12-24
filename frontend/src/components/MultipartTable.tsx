import { useRef, useState } from "react";
import { Dialogs } from "@wailsio/runtime";
import { extractErrorMessage, isDialogCancelledError } from "../utils/errors";
import type { VariableResolutionContext } from "../utils/interpolation";
import { VariableInput } from "./VariableInput";

export type MultipartFieldType = "text" | "file";

export interface MultipartRow {
  id: string;
  key: string;
  type: MultipartFieldType;
  value: string;
  enabled: boolean;
}

let nextMultipartRowId = 1;

export function createMultipartRow(
  initial?: Partial<Omit<MultipartRow, "id">>
): MultipartRow {
  const id = `mp-${nextMultipartRowId++}`;
  return {
    id,
    key: initial?.key ?? "",
    type: initial?.type ?? "text",
    value: initial?.value ?? "",
    enabled: initial?.enabled ?? true,
  };
}

function getFileBaseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

interface MultipartTableProps {
  rows: MultipartRow[];
  onChange: (rows: MultipartRow[]) => void;
  variableContext?: VariableResolutionContext | null;
}

export function MultipartTable({
  rows,
  onChange,
  variableContext,
}: MultipartTableProps) {
  const [pickingRowId, setPickingRowId] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  function handleUpdate(
    id: string,
    patch: Partial<Pick<MultipartRow, "key" | "type" | "value" | "enabled">>
  ) {
    onChange(
      rowsRef.current.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function handleTypeChange(id: string, nextType: MultipartFieldType) {
    onChange(
      rowsRef.current.map((row) =>
        row.id === id && row.type !== nextType
          ? { ...row, type: nextType, value: "" }
          : row
      )
    );
  }

  function handleDelete(id: string) {
    onChange(rowsRef.current.filter((row) => row.id !== id));
  }

  function handleAdd() {
    onChange([...rowsRef.current, createMultipartRow()]);
  }

  async function handleChooseFile(id: string) {
    if (pickingRowId !== null) {
      return;
    }

    setPickingRowId(id);
    setDialogError(null);

    try {
      const selectedPath = await Dialogs.OpenFile({
        Title: "Select file",
        CanChooseFiles: true,
        CanChooseDirectories: false,
        AllowsMultipleSelection: false,
      });

      if (typeof selectedPath === "string" && selectedPath.trim() !== "") {
        handleUpdate(id, { value: selectedPath });
      }
    } catch (err: unknown) {
      if (!isDialogCancelledError(err)) {
        setDialogError(
          extractErrorMessage(err, "Failed to open file dialog.")
        );
      }
    } finally {
      setPickingRowId(null);
    }
  }

  return (
    <div className="flex h-full flex-col">
      {dialogError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span className="truncate">{dialogError}</span>
          <button
            type="button"
            onClick={() => setDialogError(null)}
            aria-label="Dismiss file dialog error"
            className="shrink-0 rounded px-1.5 py-0.5 text-rose-600 transition-colors hover:bg-rose-500/20 dark:text-rose-300"
          >
            ×
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-sm text-ink-muted">
            <span>No multipart form fields configured.</span>
            <button
              type="button"
              onClick={handleAdd}
              className="rounded border border-line-strong bg-elevated/70 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-hover"
            >
              + Add field
            </button>
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-surface text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              <tr className="border-b border-line">
                <th className="w-10 px-3 py-2 text-center">On</th>
                <th className="w-4/12 border-l border-line px-3 py-2">
                  Key
                </th>
                <th className="w-24 border-l border-line px-3 py-2">
                  Type
                </th>
                <th className="border-l border-line px-3 py-2">Value</th>
                <th className="w-12 border-l border-line px-2 py-2 text-center">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/80">
              {rows.map((row, index) => (
                <tr
                  key={row.id}
                  className={`group transition-colors hover:bg-surface-subtle/60 ${
                    row.enabled ? "" : "bg-surface/40"
                  }`}
                >
                  <td className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) =>
                        handleUpdate(row.id, { enabled: e.target.checked })
                      }
                      aria-label={`Enable multipart field ${index + 1}`}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-line-strong bg-input accent-blue-500"
                    />
                  </td>
                  <td className="border-l border-line/80 px-2 py-1">
                    {row.type === "text" && variableContext !== undefined ? (
                      <VariableInput
                        value={row.key}
                        onChange={(key) => handleUpdate(row.id, { key })}
                        variableContext={variableContext}
                        variant="cell"
                        placeholder="Field name"
                        ariaLabel={`multipart field ${index + 1} key`}
                        disabledStyle={!row.enabled}
                        strikethrough={!row.enabled}
                      />
                    ) : (
                      <input
                        type="text"
                        value={row.key}
                        onChange={(e) =>
                          handleUpdate(row.id, { key: e.target.value })
                        }
                        placeholder="Field name"
                        aria-label={`multipart field ${index + 1} key`}
                        spellCheck={false}
                        className={`w-full rounded bg-transparent px-1.5 py-1 font-mono text-xs placeholder:text-ink-faint focus:bg-input focus:outline-none focus:ring-1 focus:ring-blue-500/70 ${
                          row.enabled
                            ? "text-ink"
                            : "text-ink-faint line-through"
                        }`}
                      />
                    )}
                  </td>
                  <td className="border-l border-line/80 px-2 py-1">
                    <select
                      value={row.type}
                      onChange={(e) =>
                        handleTypeChange(
                          row.id,
                          e.target.value as MultipartFieldType
                        )
                      }
                      aria-label={`multipart field ${index + 1} type`}
                      className={`w-full cursor-pointer rounded border border-line-strong bg-input px-2 py-1 text-xs font-medium focus:border-blue-500 focus:outline-none ${
                        row.enabled ? "text-ink" : "text-ink-faint"
                      }`}
                    >
                      <option value="text" className="bg-surface text-ink">
                        Text
                      </option>
                      <option value="file" className="bg-surface text-ink">
                        File
                      </option>
                    </select>
                  </td>
                  <td className="border-l border-line/80 px-2 py-1">
                    {row.type === "text" ? (
                      variableContext !== undefined ? (
                        <VariableInput
                          value={row.value}
                          onChange={(value) => handleUpdate(row.id, { value })}
                          variableContext={variableContext}
                          variant="cell"
                          placeholder="Value"
                          ariaLabel={`multipart field ${index + 1} value`}
                          disabledStyle={!row.enabled}
                        />
                      ) : (
                        <input
                          type="text"
                          value={row.value}
                          onChange={(e) =>
                            handleUpdate(row.id, { value: e.target.value })
                          }
                          placeholder="Value"
                          aria-label={`multipart field ${index + 1} value`}
                          spellCheck={false}
                          className={`w-full rounded bg-transparent px-1.5 py-1 font-mono text-xs placeholder:text-ink-faint focus:bg-input focus:outline-none focus:ring-1 focus:ring-blue-500/70 ${
                            row.enabled ? "text-ink" : "text-ink-faint"
                          }`}
                        />
                      )
                    ) : (
                      <div className="flex min-w-0 items-center gap-2 px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => void handleChooseFile(row.id)}
                          disabled={pickingRowId !== null}
                          aria-label={`Choose file for multipart field ${index + 1}`}
                          className="shrink-0 rounded border border-line-strong bg-elevated/70 px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {pickingRowId === row.id
                            ? "Choosing..."
                            : row.value
                              ? "Change file"
                              : "Choose file"}
                        </button>
                        {row.value ? (
                          <>
                            <div
                              title={row.value}
                              className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden font-mono text-xs"
                            >
                              <span
                                className={`shrink-0 font-medium ${
                                  row.enabled
                                    ? "text-ink"
                                    : "text-ink-faint line-through"
                                }`}
                              >
                                {getFileBaseName(row.value)}
                              </span>
                              <span className="truncate text-[11px] text-ink-muted">
                                {row.value}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleUpdate(row.id, { value: "" })}
                              aria-label={`Clear file for multipart field ${index + 1}`}
                              title="Clear file"
                              className="shrink-0 rounded px-1.5 py-0.5 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                            >
                              Clear
                            </button>
                          </>
                        ) : (
                          <span className="truncate text-xs text-ink-muted">
                            No file selected
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="border-l border-line/80 px-2 py-1 text-center">
                    <button
                      type="button"
                      onClick={() => handleDelete(row.id)}
                      aria-label={`Delete multipart field ${index + 1}`}
                      title="Delete multipart field"
                      className="rounded px-1.5 py-0.5 text-sm leading-none text-ink-muted transition-colors hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-300"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {rows.length > 0 && (
        <div className="shrink-0 border-t border-line bg-surface-subtle/40 px-3 py-2">
          <button
            type="button"
            onClick={handleAdd}
            className="rounded border border-line-strong bg-elevated/70 px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
          >
            + Add field
          </button>
        </div>
      )}
    </div>
  );
}
