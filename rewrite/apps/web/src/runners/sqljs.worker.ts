import initSqlJs, { type SqlJsStatic } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import { executeSqlRequest } from "./sqljsEngine";
import type { WorkerResultMessage, WorkerRunMessage } from "./types";

let sqlModulePromise: Promise<SqlJsStatic> | undefined;

function getSqlModule(): Promise<SqlJsStatic> {
  sqlModulePromise ??= initSqlJs({
    locateFile: () => wasmUrl,
  });
  return sqlModulePromise;
}

globalThis.addEventListener("message", (event: MessageEvent<WorkerRunMessage>) => {
  const { id, request } = event.data;
  void getSqlModule()
    .then((SQL) => {
      const result = executeSqlRequest(SQL, request);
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
