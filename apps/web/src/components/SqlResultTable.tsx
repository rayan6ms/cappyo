import { For, Show } from "solid-js";
import type { RunnerTableResult } from "../runners/types";

interface SqlResultTableProps {
  id: string;
  table: RunnerTableResult;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Uint8Array) {
    return `[BLOB ${String(value.byteLength)}B]`;
  }
  return JSON.stringify(value) ?? "";
}

export function SqlResultTable(props: SqlResultTableProps) {
  const captionId = () => `${props.id}-caption`;
  const rowCountLabel = () => {
    const count = props.table.rows.length;
    return count === 1 ? "1 linha" : `${String(count)} linhas`;
  };

  return (
    <Show when={props.table.columns.length > 0}>
      <div
        tabindex="0"
        role="region"
        aria-labelledby={captionId()}
        data-testid="sql-result-table"
        class="sql-table-wrapper rounded-lg border border-current/25 bg-(--surface-card) text-(--ink-primary)"
      >
        <table class="sql-result-table w-full text-start text-xs">
          <caption
            id={captionId()}
            class="border-b border-(--border-subtle) px-3 py-2 text-start font-semibold text-(--ink-muted)"
          >
            Resultado da consulta ({rowCountLabel()})
          </caption>
          <thead>
            <tr>
              <For each={props.table.columns}>
                {(column) => (
                  <th
                    scope="col"
                    class="border-b border-(--border-subtle) bg-(--surface-subtle) px-3 py-2 text-start font-mono font-semibold text-(--ink-primary)"
                  >
                    {column}
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody>
            <Show
              when={props.table.rows.length > 0}
              fallback={
                <tr>
                  <td colspan={props.table.columns.length} class="px-3 py-3 text-(--ink-muted)">
                    Nenhuma linha retornada.
                  </td>
                </tr>
              }
            >
              <For each={props.table.rows}>
                {(row) => (
                  <tr class="border-b border-(--border-subtle) last:border-b-0">
                    <For each={props.table.columns}>
                      {(column, colIndex) => {
                        const cell = () => row[colIndex()];
                        return (
                          <td
                            data-col-label={column}
                            class="px-3 py-2 font-mono text-(--ink-primary)"
                          >
                            {formatCell(cell())}
                          </td>
                        );
                      }}
                    </For>
                  </tr>
                )}
              </For>
            </Show>
          </tbody>
        </table>
      </div>
    </Show>
  );
}
