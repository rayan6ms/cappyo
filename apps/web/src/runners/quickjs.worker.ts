import RELEASE_SYNC from "@jitl/quickjs-wasmfile-release-sync";
import wasmUrl from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import { executeQuickJsRequest } from "./quickjsEngine";
import type { WorkerResultMessage, WorkerRunMessage } from "./types";

let modulePromise: Promise<QuickJSWASMModule> | undefined;

function getQuickJSModule(): Promise<QuickJSWASMModule> {
  modulePromise ??= newQuickJSWASMModuleFromVariant(
    newVariant(RELEASE_SYNC, {
      wasmLocation: wasmUrl,
    }),
  );
  return modulePromise;
}

globalThis.addEventListener("message", (event: MessageEvent<WorkerRunMessage>) => {
  const { id, request } = event.data;
  void getQuickJSModule()
    .then((quickjs) => {
      const result = executeQuickJsRequest(quickjs, request);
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
