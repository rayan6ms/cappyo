import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import initSqlJs from "sql.js";
import { describe, expect, test } from "vitest";
import {
  compareSqlResult,
  containsRestrictedSql,
  hasExplicitCommittedTransaction,
} from "./sqlContract";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rewriteRoot = resolve(currentDir, "../../../..");

describe("SQL grading contract", () => {
  test("compares columns, order rules, and duplicate row multiplicity accurately", () => {
    const expected = {
      columns: ["name", "email"],
      rows: [
        ["João Silva", "joao@example.com"],
        ["Maria Souza", "maria@example.com"],
        ["Ana Costa", "ana@example.com"],
      ],
      orderMatters: false,
    };

    expect(
      compareSqlResult(
        {
          columns: ["NAME", "EMAIL"],
          rows: [
            ["Ana Costa", "ana@example.com"],
            ["João Silva", "joao@example.com"],
            ["Maria Souza", "maria@example.com"],
          ],
        },
        expected,
      ).passed,
    ).toBe(true);

    expect(
      compareSqlResult(
        {
          columns: ["name", "email"],
          rows: [
            ["Ana Costa", "ana@example.com"],
            ["João Silva", "joao@example.com"],
            ["Maria Souza", "maria@example.com"],
          ],
        },
        { ...expected, orderMatters: true },
      ).passed,
    ).toBe(false);

    expect(
      compareSqlResult(
        {
          columns: ["tag"],
          rows: [["a"], ["a"], ["b"]],
        },
        {
          columns: ["tag"],
          rows: [["a"], ["b"], ["b"]],
          orderMatters: false,
        },
      ).passed,
    ).toBe(false);
  });

  test("requires an explicit BEGIN TRANSACTION + COMMIT for transaction challenges like dml-04-writing", () => {
    expect(
      hasExplicitCommittedTransaction(
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2; COMMIT;",
      ),
    ).toBe(true);

    expect(hasExplicitCommittedTransaction("UPDATE products SET stock = 0 WHERE id = 2;")).toBe(
      false,
    );

    expect(
      hasExplicitCommittedTransaction(
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2;",
      ),
    ).toBe(false);

    expect(
      hasExplicitCommittedTransaction(
        "BEGIN TRANSACTION; UPDATE products SET stock = 0 WHERE id = 2; ROLLBACK;",
      ),
    ).toBe(false);
  });

  test("blocks ATTACH DATABASE and load_extension while allowing standard queries", () => {
    expect(containsRestrictedSql("ATTACH DATABASE 'other.db' AS other;")).toBeDefined();
    expect(containsRestrictedSql("SELECT load_extension('evil');")).toBeDefined();
    expect(
      containsRestrictedSql("SELECT name, email FROM users WHERE active = 1;"),
    ).toBeUndefined();
  });

  test("executes the fresh D1 learning migration cleanly in SQLite and enforces constraints", async () => {
    const wasmBuffer = readFileSync(new URL(import.meta.resolve("sql.js/dist/sql-wasm.wasm")));
    const wasmBinary = wasmBuffer.buffer.slice(
      wasmBuffer.byteOffset,
      wasmBuffer.byteOffset + wasmBuffer.byteLength,
    );
    const SQL = await initSqlJs({ wasmBinary });
    const db = new SQL.Database();
    try {
      const migration0001 = readFileSync(
        resolve(rewriteRoot, "db/learning/migrations/0001_initial_learning.sql"),
        "utf8",
      );
      const migration0002 = readFileSync(
        resolve(rewriteRoot, "db/learning/migrations/0002_progress_sync_and_deletion.sql"),
        "utf8",
      );
      db.exec(migration0001);
      db.exec(migration0002);

      const [tables] = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
      expect(tables?.values.map((row) => row[0])).toEqual([
        "account_deletion_jobs",
        "learner_profiles",
        "lesson_progress",
        "submission_receipts",
        "xp_awards",
      ]);

      db.run(
        "INSERT INTO xp_awards (user_id, award_key, exercise_id, points, created_at) VALUES (?, ?, ?, ?, ?)",
        [
          "u1",
          "first:js-fundamentos-01-choice",
          "js-fundamentos-01-choice",
          10,
          "2026-12-01T00:00:00Z",
        ],
      );
      expect(() => {
        db.run(
          "INSERT INTO xp_awards (user_id, award_key, exercise_id, points, created_at) VALUES (?, ?, ?, ?, ?)",
          [
            "u1",
            "first:js-fundamentos-01-choice",
            "js-fundamentos-01-choice",
            10,
            "2026-12-01T00:01:00Z",
          ],
        );
      }).toThrow(/UNIQUE/);
    } finally {
      db.close();
    }
  });
});
