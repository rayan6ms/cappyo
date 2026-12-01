import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type ApiHealthResponse = components["schemas"]["ApiHealthResponse"];
export type AuthenticatedUserResponse = components["schemas"]["AuthenticatedUserResponse"];
export type LessonProgressItem = components["schemas"]["LessonProgressItem"];
export type ResumePosition = components["schemas"]["ResumePosition"];
export type CompletionOperation = components["schemas"]["CompletionOperation"];
export type ResumePositionUpdate = components["schemas"]["ResumePositionUpdate"];
export type ProgressSnapshotResponse = components["schemas"]["ProgressSnapshotResponse"];
export type ProgressSyncRequest = components["schemas"]["ProgressSyncRequest"];
export type ProgressSyncResponse = components["schemas"]["ProgressSyncResponse"];
export type GuestImportRequest = components["schemas"]["GuestImportRequest"];
export type GuestImportResponse = components["schemas"]["GuestImportResponse"];
export type CheckpointSubmitRequest = components["schemas"]["CheckpointSubmitRequest"];
export type CheckpointSubmitResponse = components["schemas"]["CheckpointSubmitResponse"];

type ApiOutcome<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
    };

export function createCappyoApiClient(options?: {
  baseUrl?: string;
  fetch?: (input: Request) => Promise<Response>;
}) {
  const defaultBaseUrl =
    typeof window !== "undefined" && window.location.origin !== "null"
      ? window.location.origin
      : "";
  return createClient<paths>({
    baseUrl: options?.baseUrl ?? defaultBaseUrl,
    ...(options?.fetch ? { fetch: options.fetch } : {}),
  });
}

export async function fetchApiHealth(
  client = createCappyoApiClient(),
): Promise<ApiOutcome<ApiHealthResponse>> {
  try {
    const result = await client.GET("/api/v1/health");
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message:
        result.error.message ||
        "API indisponível no momento. A prática como visitante continua funcionando.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message:
        "Não foi possível alcançar a API agora. As lições como visitante continuam disponíveis.",
    };
  }
}

export async function fetchAuthenticatedUser(
  bearerToken: string,
  client = createCappyoApiClient(),
): Promise<ApiOutcome<AuthenticatedUserResponse>> {
  try {
    const result = await client.GET("/api/v1/me", {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
    });
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message: result.error.message || "Não foi possível validar sua sessão na API neste momento.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message: "Não foi possível alcançar a API agora.",
    };
  }
}

export async function fetchProgressSnapshot(
  bearerToken: string,
  client = createCappyoApiClient(),
): Promise<ApiOutcome<ProgressSnapshotResponse>> {
  try {
    const result = await client.GET("/api/v1/progress", {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
    });
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message: result.error.message || "Não foi possível carregar o progresso da conta agora.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message: "Não foi possível alcançar a API de progresso agora.",
    };
  }
}

export async function syncProgressToServer(
  bearerToken: string,
  body: ProgressSyncRequest,
  client = createCappyoApiClient(),
): Promise<ApiOutcome<ProgressSyncResponse>> {
  try {
    const result = await client.POST("/api/v1/progress/sync", {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      body,
    });
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message: result.error.message || "Não foi possível sincronizar o progresso agora.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message: "Sem conexão com a API. O salvamento foi mantido na fila local.",
    };
  }
}

export async function importGuestProgressToServer(
  bearerToken: string,
  body: GuestImportRequest,
  client = createCappyoApiClient(),
): Promise<ApiOutcome<GuestImportResponse>> {
  try {
    const result = await client.POST("/api/v1/progress/import-guest", {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      body,
    });
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message: result.error.message || "Não foi possível importar o progresso de visitante agora.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message: "Sem conexão com a API para importar o progresso de visitante.",
    };
  }
}

export async function submitCheckpointToServer(
  bearerToken: string,
  body: CheckpointSubmitRequest,
  client = createCappyoApiClient(),
): Promise<ApiOutcome<CheckpointSubmitResponse>> {
  try {
    const result = await client.POST("/api/v1/checkpoints/submit", {
      headers: {
        authorization: `Bearer ${bearerToken}`,
      },
      body,
    });
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      status: result.response.status,
      code: result.error.code || `http_${String(result.response.status)}`,
      message:
        result.error.message || "Não foi possível validar o checkpoint no servidor neste momento.",
    };
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_unavailable",
      message:
        "Sem conexão com a API agora. Você pode continuar concluindo as atividades de prática normalmente.",
    };
  }
}
