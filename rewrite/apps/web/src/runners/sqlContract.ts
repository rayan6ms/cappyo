import type { SqlExpectedResult, SqlOrderSpec } from "@cappyo/content-build/types";
import type { RunnerTableResult } from "./types";

export interface SqlTableSnapshot {
  name: string;
  columns: Array<{
    name: string;
    type: string;
    notNull: boolean;
    defaultValue: string | null;
    primaryKey: number;
  }>;
  foreignKeys: Array<{
    from: string;
    table: string;
    to: string;
  }>;
  indexes: Array<{
    name: string;
    unique: boolean;
    columns: string[];
  }>;
  rows: unknown[][];
}

export interface SqlDatabaseSnapshot {
  inTransaction: boolean;
  tables: SqlTableSnapshot[];
}

function stripSqlCommentsAndLiterals(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/'(?:''|[^'])*'/g, "''");
}

function splitSqlStatements(sql: string): string[] {
  return stripSqlCommentsAndLiterals(sql)
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function containsRestrictedSql(sql: string): string | undefined {
  const cleaned = stripSqlCommentsAndLiterals(sql);
  if (/\b(?:ATTACH|DETACH)\s+DATABASE\b/i.test(cleaned)) {
    return "Comandos ATTACH/DETACH DATABASE não são permitidos no banco de prática.";
  }
  if (/\bload_extension\s*\(/i.test(cleaned)) {
    return "Carregamento de extensões SQLite não é permitido no banco de prática.";
  }
  return undefined;
}

export function hasExplicitCommittedTransaction(sql: string): boolean {
  const statements = splitSqlStatements(sql);
  let depth = 0;
  let sawWriteInsideTx = false;
  let committedWriteTx = false;

  for (const stmt of statements) {
    if (/^BEGIN(?:\s+(?:DEFERRED|IMMEDIATE|EXCLUSIVE))?(?:\s+TRANSACTION)?$/i.test(stmt)) {
      if (depth > 0) {
        return false;
      }
      depth = 1;
      sawWriteInsideTx = false;
      continue;
    }

    if (/^(?:COMMIT|END)(?:\s+TRANSACTION)?$/i.test(stmt)) {
      if (depth === 0) {
        return false;
      }
      if (sawWriteInsideTx) {
        committedWriteTx = true;
      }
      depth = 0;
      continue;
    }

    if (/^ROLLBACK(?:\s+TRANSACTION)?$/i.test(stmt)) {
      depth = 0;
      sawWriteInsideTx = false;
      continue;
    }

    if (depth > 0 && /^(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i.test(stmt)) {
      sawWriteInsideTx = true;
    }
  }

  return depth === 0 && committedWriteTx;
}

function normalizeNumeric(value: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  return Math.round(value * 1_000_000) / 1_000_000;
}

function normalizeSqlCell(value: unknown, isBooleanColumn: boolean): unknown {
  if (value === undefined) {
    return null;
  }
  if (isBooleanColumn) {
    if (value === 1 || value === true) {
      return 1;
    }
    if (value === 0 || value === false) {
      return 0;
    }
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "number") {
    return normalizeNumeric(value);
  }
  return value;
}

function cellToString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function compareCellValues(a: unknown, b: unknown): number {
  if (a === b) {
    return 0;
  }
  if (a === null || a === undefined) {
    return -1;
  }
  if (b === null || b === undefined) {
    return 1;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  return cellToString(a).localeCompare(cellToString(b));
}

function isOrderedBySpecs(rows: unknown[][], specs: SqlOrderSpec[]): boolean {
  for (let i = 1; i < rows.length; i += 1) {
    const prev = rows[i - 1];
    const curr = rows[i];
    if (!prev || !curr) {
      continue;
    }
    for (const spec of specs) {
      const cmp = compareCellValues(prev[spec.columnIndex], curr[spec.columnIndex]);
      if (cmp === 0) {
        continue;
      }
      const ok = spec.direction === "DESC" ? cmp > 0 : cmp < 0;
      if (!ok) {
        return false;
      }
      break;
    }
  }
  return true;
}

export function compareSqlResult(
  actual: RunnerTableResult,
  expected: SqlExpectedResult,
  booleanColumns: string[] = [],
): { passed: boolean; reason?: string } {
  if (actual.columns.length !== expected.columns.length) {
    return {
      passed: false,
      reason: `Esperava ${String(expected.columns.length)} coluna(s) (${expected.columns.join(", ")}), mas obteve ${String(actual.columns.length)} (${actual.columns.join(", ") || "nenhuma"}).`,
    };
  }

  const flexibleSet = new Set((expected.flexibleAliases ?? []).map((alias) => alias.toLowerCase()));
  for (let i = 0; i < expected.columns.length; i += 1) {
    const expCol = expected.columns[i] ?? "";
    const actCol = actual.columns[i] ?? "";
    if (actCol.toLowerCase() !== expCol.toLowerCase() && !flexibleSet.has(expCol.toLowerCase())) {
      return {
        passed: false,
        reason: `Coluna na posição ${String(i + 1)} esperada como "${expCol}", mas obteve "${actCol}".`,
      };
    }
  }

  if (actual.rows.length !== expected.rows.length) {
    return {
      passed: false,
      reason: `Esperava ${String(expected.rows.length)} linha(s), mas obteve ${String(actual.rows.length)}.`,
    };
  }

  const boolSet = new Set(booleanColumns.map((col) => col.toLowerCase()));
  const normalizeTuples = (columns: string[], rows: unknown[][]): unknown[][] =>
    rows.map((row) =>
      columns.map((col, idx) => normalizeSqlCell(row[idx], boolSet.has(col.toLowerCase()))),
    );

  const actualTuples = normalizeTuples(actual.columns, actual.rows);
  const expectedTuples = normalizeTuples(expected.columns, expected.rows);
  const actualKeys = actualTuples.map((tuple) => JSON.stringify(tuple));
  const expectedKeys = expectedTuples.map((tuple) => JSON.stringify(tuple));

  if (expected.orderBy && expected.orderBy.length > 0) {
    const sortedActual = actualKeys.toSorted();
    const sortedExpected = expectedKeys.toSorted();
    for (let i = 0; i < sortedExpected.length; i += 1) {
      if (sortedActual[i] !== sortedExpected[i]) {
        return {
          passed: false,
          reason:
            "Os dados retornados diferem do resultado esperado. Verifique filtros, valores e duplicatas.",
        };
      }
    }
    if (!isOrderedBySpecs(actualTuples, expected.orderBy)) {
      return {
        passed: false,
        reason: "As linhas retornadas não estão na ordem esperada pelo ORDER BY.",
      };
    }
    return { passed: true };
  }

  if (expected.orderMatters === true) {
    for (let i = 0; i < expectedKeys.length; i += 1) {
      if (actualKeys[i] !== expectedKeys[i]) {
        return {
          passed: false,
          reason: "As linhas retornadas não estão na ordem ou com os valores esperados.",
        };
      }
    }
    return { passed: true };
  }

  const sortedActual = actualKeys.toSorted();
  const sortedExpected = expectedKeys.toSorted();
  for (let i = 0; i < sortedExpected.length; i += 1) {
    if (sortedActual[i] !== sortedExpected[i]) {
      return {
        passed: false,
        reason:
          "Os dados retornados diferem do resultado esperado. Verifique filtros, valores e duplicatas.",
      };
    }
  }
  return { passed: true };
}

function normalizeColumnType(type: string): string {
  const upper = type.trim().toUpperCase();
  return upper === "INT" ? "INTEGER" : upper;
}

function normalizeSnapshotTable(table: SqlTableSnapshot) {
  return {
    name: table.name.toLowerCase(),
    columns: table.columns
      .map((column) => ({
        name: column.name.toLowerCase(),
        type: normalizeColumnType(column.type),
        notNull: column.notNull,
        defaultValue: column.defaultValue?.trim() ?? null,
        primaryKey: column.primaryKey,
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
    foreignKeys: table.foreignKeys
      .map((fk) => ({
        from: fk.from.toLowerCase(),
        table: fk.table.toLowerCase(),
        to: fk.to.toLowerCase(),
      }))
      .toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    indexes: table.indexes
      .map((idx) => ({
        name: idx.name.toLowerCase(),
        unique: idx.unique,
        columns: idx.columns.map((col) => col.toLowerCase()),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
    rows: table.rows
      .map((row) =>
        JSON.stringify(
          row.map((cell) => (typeof cell === "number" ? normalizeNumeric(cell) : cell)),
        ),
      )
      .toSorted(),
  };
}

export function compareDatabaseSnapshots(
  actual: SqlDatabaseSnapshot,
  expected: SqlDatabaseSnapshot,
): boolean {
  if (actual.inTransaction !== expected.inTransaction) {
    return false;
  }
  if (actual.tables.length !== expected.tables.length) {
    return false;
  }
  const actualTables = actual.tables
    .map(normalizeSnapshotTable)
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const expectedTables = expected.tables
    .map(normalizeSnapshotTable)
    .toSorted((a, b) => a.name.localeCompare(b.name));
  return JSON.stringify(actualTables) === JSON.stringify(expectedTables);
}
