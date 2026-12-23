import type { VariableResolutionContext } from "../utils/interpolation";
import { VariableInput } from "./VariableInput";

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

let nextRowId = 1;

export function createKeyValueRow(
  initial?: Partial<Omit<KeyValueRow, "id">>
): KeyValueRow {
  const id = `kv-${nextRowId++}`;
  return {
    id,
    key: initial?.key ?? "",
    value: initial?.value ?? "",
    enabled: initial?.enabled ?? true,
  };
}

interface KeyValueTableProps {
  rows: KeyValueRow[];
  onChange: (rows: KeyValueRow[]) => void;
  variableContext?: VariableResolutionContext | null;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addButtonLabel?: string;
  emptyMessage?: string;
  itemLabel?: string;
}

export function KeyValueTable({
  rows,
  onChange,
  variableContext,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addButtonLabel = "Add row",
  emptyMessage = "No entries yet.",
  itemLabel = "row",
}: KeyValueTableProps) {
  function handleUpdate(
    id: string,
    patch: Partial<Pick<KeyValueRow, "key" | "value" | "enabled">>
  ) {
    onChange(
      rows.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function handleDelete(id: string) {
    onChange(rows.filter((row) => row.id !== id));
  }

  function handleAdd() {
    onChange([...rows, createKeyValueRow()]);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-sm text-slate-500">
            <span>{emptyMessage}</span>
            <button
              type="button"
              onClick={handleAdd}
              className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800"
            >
              + {addButtonLabel}
            </button>
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-slate-900/95 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <tr className="border-b border-slate-800">
                <th className="w-10 px-3 py-2 text-center">On</th>
                <th className="w-5/12 border-l border-slate-800 px-3 py-2">
                  Key
                </th>
                <th className="border-l border-slate-800 px-3 py-2">Value</th>
                <th className="w-12 border-l border-slate-800 px-2 py-2 text-center">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {rows.map((row, index) => (
                <tr
                  key={row.id}
                  className={`group transition-colors hover:bg-slate-900/40 ${
                    row.enabled ? "" : "bg-slate-950/60"
                  }`}
                >
                  <td className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(e) =>
                        handleUpdate(row.id, { enabled: e.target.checked })
                      }
                      aria-label={`Enable ${itemLabel} ${index + 1}`}
                      className="h-3.5 w-3.5 cursor-pointer rounded border-slate-600 bg-slate-900 accent-blue-500"
                    />
                  </td>
                  <td className="border-l border-slate-800/80 px-2 py-1">
                    {variableContext !== undefined ? (
                      <VariableInput
                        value={row.key}
                        onChange={(key) => handleUpdate(row.id, { key })}
                        variableContext={variableContext}
                        variant="cell"
                        placeholder={keyPlaceholder}
                        ariaLabel={`${itemLabel} ${index + 1} key`}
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
                        placeholder={keyPlaceholder}
                        aria-label={`${itemLabel} ${index + 1} key`}
                        spellCheck={false}
                        className={`w-full rounded bg-transparent px-1.5 py-1 font-mono text-xs placeholder:text-slate-600 focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500/70 ${
                          row.enabled
                            ? "text-slate-200"
                            : "text-slate-500 line-through"
                        }`}
                      />
                    )}
                  </td>
                  <td className="border-l border-slate-800/80 px-2 py-1">
                    {variableContext !== undefined ? (
                      <VariableInput
                        value={row.value}
                        onChange={(value) => handleUpdate(row.id, { value })}
                        variableContext={variableContext}
                        variant="cell"
                        placeholder={valuePlaceholder}
                        ariaLabel={`${itemLabel} ${index + 1} value`}
                        disabledStyle={!row.enabled}
                      />
                    ) : (
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) =>
                          handleUpdate(row.id, { value: e.target.value })
                        }
                        placeholder={valuePlaceholder}
                        aria-label={`${itemLabel} ${index + 1} value`}
                        spellCheck={false}
                        className={`w-full rounded bg-transparent px-1.5 py-1 font-mono text-xs placeholder:text-slate-600 focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500/70 ${
                          row.enabled ? "text-slate-200" : "text-slate-500"
                        }`}
                      />
                    )}
                  </td>
                  <td className="border-l border-slate-800/80 px-2 py-1 text-center">
                    <button
                      type="button"
                      onClick={() => handleDelete(row.id)}
                      aria-label={`Delete ${itemLabel} ${index + 1}`}
                      title={`Delete ${itemLabel}`}
                      className="rounded px-1.5 py-0.5 text-sm leading-none text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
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
        <div className="shrink-0 border-t border-slate-800/80 bg-slate-900/20 px-3 py-2">
          <button
            type="button"
            onClick={handleAdd}
            className="rounded border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-800 hover:text-slate-100"
          >
            + {addButtonLabel}
          </button>
        </div>
      )}
    </div>
  );
}
