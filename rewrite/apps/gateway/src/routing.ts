export type GatewayFetcher = Pick<Fetcher, "fetch">;

export interface GatewayEnv {
  ASSETS: GatewayFetcher;
  API_SERVICE?: GatewayFetcher;
}

const PUBLIC_API_READ_PATHS = new Set<string>(["/api/v1/health"]);

const STRIPPED_INBOUND_HEADERS = [
  "x-cappyo-internal",
  "x-cappyo-verified-user",
  "x-cappyo-actor-id",
];

function jsonError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify({ code, message }), { status, headers });
}

function isAuthRoute(pathname: string): boolean {
  return pathname === "/api/auth" || pathname.startsWith("/api/auth/");
}

function isApiRoute(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function sanitizeForwardedRequest(request: Request): Request {
  const headers = new Headers(request.headers);
  for (const headerName of STRIPPED_INBOUND_HEADERS) {
    headers.delete(headerName);
  }
  return new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? null : request.body,
    redirect: "manual",
  });
}

export async function handleGatewayRequest(request: Request, env: GatewayEnv): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (!isApiRoute(pathname)) {
    return env.ASSETS.fetch(request);
  }

  if (isAuthRoute(pathname)) {
    return jsonError(
      501,
      "auth_not_configured",
      "Autenticação será habilitada na próxima etapa. As lições como visitante continuam disponíveis.",
    );
  }

  if (PUBLIC_API_READ_PATHS.has(pathname)) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonError(405, "method_not_allowed", "Método HTTP não permitido para esta rota.", {
        allow: "GET, HEAD",
      });
    }

    if (!env.API_SERVICE) {
      return jsonError(
        503,
        "api_service_unavailable",
        "API de conta indisponível no momento. A prática como visitante continua funcionando.",
      );
    }

    try {
      const upstream = sanitizeForwardedRequest(request);
      const response = await env.API_SERVICE.fetch(upstream);
      const headers = new Headers(response.headers);
      headers.set("cache-control", "no-store");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch {
      return jsonError(
        503,
        "api_service_unavailable",
        "API de conta indisponível no momento. A prática como visitante continua funcionando.",
      );
    }
  }

  return jsonError(404, "route_not_found", "Rota da API não encontrada.");
}
