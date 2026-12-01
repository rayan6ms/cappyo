import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

type ApiHealthResponse = components["schemas"]["ApiHealthResponse"];

type ApiHealthOutcome =
  | {
      ok: true;
      data: ApiHealthResponse;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

export function createCappyoApiClient(options?: {
  baseUrl?: string;
  fetch?: (input: Request) => Promise<Response>;
}) {
  return createClient<paths>({
    baseUrl: options?.baseUrl ?? "",
    ...(options?.fetch ? { fetch: options.fetch } : {}),
  });
}

export async function fetchApiHealth(client = createCappyoApiClient()): Promise<ApiHealthOutcome> {
  try {
    const result = await client.GET("/api/v1/health");
    if (result.data) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      code: result.error.code || `http_${String(result.response.status)}`,
      message:
        result.error.message ||
        "API indisponível no momento. A prática como visitante continua funcionando.",
    };
  } catch {
    return {
      ok: false,
      code: "network_unavailable",
      message:
        "Não foi possível alcançar a API agora. As lições como visitante continuam disponíveis.",
    };
  }
}
