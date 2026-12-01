import type { SqlExpectedResult } from "@cappyo/content-build/types";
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
  return value;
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
  const normalizeRows = (columns: string[], rows: unknown[][]): string[] =>
    rows.map((row) =>
      JSON.stringify(
        columns.map((col, idx) => normalizeSqlCell(row[idx], boolSet.has(col.toLowerCase()))),
      ),
    );

  const actualKeys = normalizeRows(actual.columns, actual.rows);
  const expectedKeys = normalizeRows(expected.columns, expected.rows);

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

function normalizeSnapshotTable(table: SqlTableSnapshot) {
  return {
    name: table.name.toLowerCase(),
    columns: table.columns
      .map((column) => ({
        name: column.name.toLowerCase(),
        type: column.type.toUpperCase(),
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
    rows: table.rows.map((row) => JSON.stringify(row)).toSorted(),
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
