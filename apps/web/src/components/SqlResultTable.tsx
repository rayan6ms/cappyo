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
    return count === 1 ? "1 linha retornada" : `${String(count)} linhas retornadas`;
  };

  return (
    <Show when={props.table.columns.length > 0}>
      <div
        tabindex="0"
        role="region"
        aria-labelledby={captionId()}
        data-testid="sql-result-table"
        class="sql-table-wrapper overflow-hidden rounded-xl border-2 border-(--border-subtle) bg-(--surface-card) text-(--ink-primary)"
      >
        <table class="sql-result-table w-full text-start text-sm">
          <caption
            id={captionId()}
            class="border-b-2 border-(--border-subtle) bg-(--surface-subtle) px-3.5 py-2 text-start text-xs font-extrabold text-(--ink-muted)"
          >
            Resultado da consulta ({rowCountLabel()})
          </caption>
          <thead>
            <tr>
              <For each={props.table.columns}>
                {(column) => (
                  <th
                    scope="col"
                    class="border-b-2 border-(--border-subtle) bg-(--surface-subtle) px-3.5 py-2 text-start font-mono text-xs font-extrabold text-(--ink-primary)"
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
                  <td
                    colspan={props.table.columns.length}
                    class="px-3.5 py-3 text-sm font-semibold text-(--ink-muted)"
                  >
                    A consulta foi executada com sucesso, mas não retornou registros.
                  </td>
                </tr>
              }
            >
              <For each={props.table.rows}>
                {(row) => (
                  <tr class="border-b-2 border-(--border-subtle) last:border-b-0 hover:bg-(--surface-subtle)">
                    <For each={props.table.columns}>
                      {(column, colIndex) => {
                        const cell = () => row[colIndex()];
                        const isNull = () => cell() === null || cell() === undefined;
                        return (
                          <td
                            data-col-label={column}
                            class={`px-3.5 py-2 font-mono text-xs ${
                              isNull() ? "italic text-(--ink-muted)" : "text-(--ink-primary)"
                            }`}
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
