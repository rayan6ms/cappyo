import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import {
  compareDatabaseSnapshots,
  compareSqlResult,
  containsRestrictedSql,
  hasExplicitCommittedTransaction,
  type SqlDatabaseSnapshot,
  type SqlTableSnapshot,
} from "./sqlContract";
import type {
  RunnerRequest,
  RunnerResult,
  RunnerTableResult,
  WorkerResultMessage,
  WorkerRunMessage,
} from "./types";

const MAX_DISPLAY_ROWS = 200;

let sqlModulePromise: Promise<SqlJsStatic> | undefined;

function getSqlModule(): Promise<SqlJsStatic> {
  sqlModulePromise ??= initSqlJs({
    locateFile: () => wasmUrl,
  });
  return sqlModulePromise;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function isInTransaction(db: Database): boolean {
  try {
    db.exec("BEGIN; ROLLBACK;");
    return false;
  } catch {
    return true;
  }
}

function snapshotDatabase(db: Database): SqlDatabaseSnapshot {
  const [tablesResult] = db.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const tableNames = (tablesResult?.values ?? []).map((row) => String(row[0]));

  const tables: SqlTableSnapshot[] = tableNames.map((tableName) => {
    const [colInfo] = db.exec(`PRAGMA table_info(${quoteIdentifier(tableName)})`);
    const columns = (colInfo?.values ?? []).map((row) => ({
      name: String(row[1]),
      type: String(row[2] ?? "").trim(),
      notNull: Number(row[3]) !== 0,
      defaultValue: row[4] === null || row[4] === undefined ? null : String(row[4]),
      primaryKey: Number(row[5]),
    }));

    const [fkInfo] = db.exec(`PRAGMA foreign_key_list(${quoteIdentifier(tableName)})`);
    const foreignKeys = (fkInfo?.values ?? []).map((row) => ({
      from: String(row[3]),
      table: String(row[2]),
      to: String(row[4] ?? ""),
    }));

    const [idxList] = db.exec(`PRAGMA index_list(${quoteIdentifier(tableName)})`);
    const indexes = (idxList?.values ?? [])
      .filter((row) => !String(row[1]).startsWith("sqlite_autoindex_"))
      .map((row) => {
        const idxName = String(row[1]);
        const [idxInfo] = db.exec(`PRAGMA index_info(${quoteIdentifier(idxName)})`);
        return {
          name: idxName,
          unique: Number(row[2]) !== 0,
          columns: (idxInfo?.values ?? []).map((item) => String(item[2])),
        };
      });

    const [rowResult] = db.exec(`SELECT * FROM ${quoteIdentifier(tableName)}`);
    return {
      name: tableName,
      columns,
      foreignKeys,
      indexes,
      rows: rowResult ? rowResult.values : [],
    };
  });

  return {
    inTransaction: isInTransaction(db),
    tables,
  };
}

function createSeededDatabase(SQL: SqlJsStatic, seedSql: string): Database {
  const db = new SQL.Database();
  if (seedSql.trim().length > 0) {
    db.exec(seedSql);
  }
  return db;
}

async function executeSqlRequest(request: RunnerRequest): Promise<RunnerResult> {
  const startedAt = performance.now();
  const query = request.code.trim();
  if (!query) {
    return {
      ok: false,
      passed: false,
      output: [],
      error: "Digite sua consulta SQL antes de executar.",
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  const restrictedError = containsRestrictedSql(query);
  if (restrictedError) {
    return {
      ok: false,
      passed: false,
      output: [],
      error: restrictedError,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  const sqlCheck = request.sqlCheck;
  const seedSql = sqlCheck ? (request.fixtures?.[sqlCheck.fixtureId] ?? "") : "";
  if (sqlCheck && !seedSql) {
    return {
      ok: false,
      passed: false,
      output: [],
      error: `Fixture "${sqlCheck.fixtureId}" não carregada para este exercício.`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  const SQL = await getSqlModule();
  let db: Database | undefined;
  try {
    db = createSeededDatabase(SQL, seedSql);
    const resultSets = db.exec(query);
    const lastSet = resultSets.at(-1);
    const fullTable: RunnerTableResult = {
      columns: lastSet?.columns ?? [],
      rows: lastSet?.values ?? [],
    };
    const displayTable: RunnerTableResult = {
      columns: fullTable.columns,
      rows: fullTable.rows.slice(0, MAX_DISPLAY_ROWS),
    };
    const output: string[] = [];
    if (fullTable.rows.length > MAX_DISPLAY_ROWS) {
      output.push(
        `Exibindo as primeiras ${String(MAX_DISPLAY_ROWS)} de ${String(fullTable.rows.length)} linhas.`,
      );
    }

    if (sqlCheck?.requireExplicitTransaction === true) {
      if (!hasExplicitCommittedTransaction(query)) {
        return {
          ok: true,
          passed: false,
          output,
          table: displayTable,
          error:
            "Use uma transação explícita com BEGIN TRANSACTION e COMMIT ao redor da alteração.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }
    }

    if (sqlCheck?.compareDatabaseState === true) {
      if (!request.solutionCode) {
        return {
          ok: false,
          passed: false,
          output,
          table: displayTable,
          error: "Consulta de referência ausente para validar o estado do banco.",
          durationMs: Math.round(performance.now() - startedAt),
        };
      }
      const actualSnapshot = snapshotDatabase(db);
      const expectedDb = createSeededDatabase(SQL, seedSql);
      try {
        expectedDb.exec(request.solutionCode);
        const expectedSnapshot = snapshotDatabase(expectedDb);
        const passed = compareDatabaseSnapshots(actualSnapshot, expectedSnapshot);
        return {
          ok: true,
          passed,
          output,
          table: displayTable,
          ...(passed
            ? {}
            : {
                error: "O estado final do banco não corresponde ao esperado pela atividade.",
              }),
          durationMs: Math.round(performance.now() - startedAt),
        };
      } finally {
        expectedDb.close();
      }
    }

    if (sqlCheck?.expectedResult) {
      const comparison = compareSqlResult(
        fullTable,
        sqlCheck.expectedResult,
        sqlCheck.booleanColumns,
      );
      return {
        ok: true,
        passed: comparison.passed,
        output,
        table: displayTable,
        ...(comparison.reason !== undefined ? { error: comparison.reason } : {}),
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    return {
      ok: true,
      passed: true,
      output,
      table: displayTable,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (error: unknown) {
    return {
      ok: false,
      passed: false,
      output: [],
      error:
        error instanceof Error
          ? `Erro no SQL: ${error.message}`
          : "Não foi possível executar a consulta SQL.",
      durationMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    db?.close();
  }
}

globalThis.addEventListener("message", (event: MessageEvent<WorkerRunMessage>) => {
  const { id, request } = event.data;
  void executeSqlRequest(request)
    .then((result) => {
      const message: WorkerResultMessage = { id, result };
      globalThis.postMessage(message);
    })
    .catch((error: unknown) => {
      const message: WorkerResultMessage = {
        id,
        result: {
          ok: false,
          passed: false,
          output: [],
          error: error instanceof Error ? error.message : String(error),
          durationMs: 0,
        },
      };
      globalThis.postMessage(message);
    });
});
