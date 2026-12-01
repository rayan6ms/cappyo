import { handleAuthRequest } from "./auth";
import type { IdentityDbClient } from "./deletion";

export type GatewayFetcher = Pick<Fetcher, "fetch">;

export interface GatewayEnv {
  ASSETS: GatewayFetcher;
  API_SERVICE?: GatewayFetcher;
  IDENTITY_DB?: D1Database | IdentityDbClient;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  API_TOKEN_SIGNING_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const PUBLIC_API_ROUTE_METHODS = new Map<string, readonly string[]>([
  ["/api/v1/health", ["GET", "HEAD"]],
  ["/api/v1/me", ["GET", "HEAD"]],
  ["/api/v1/progress", ["GET", "HEAD"]],
  ["/api/v1/progress/sync", ["POST"]],
  ["/api/v1/progress/import-guest", ["POST"]],
  ["/api/v1/checkpoints/submit", ["POST"]],
]);

const MAX_PUBLIC_API_BODY_BYTES = 65_536;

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
  headers.set("x-content-type-options", "nosniff");
  headers.set("cross-origin-resource-policy", "same-origin");
  return new Response(JSON.stringify({ code, message }), { status, headers });
}

function isAuthRoute(pathname: string): boolean {
  return pathname === "/api/auth" || pathname.startsWith("/api/auth/");
}

function isApiRoute(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

async function readBoundedBody(request: Request): Promise<ArrayBuffer | null | "too_large"> {
  if (request.method === "GET" || request.method === "HEAD") {
    return null;
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_PUBLIC_API_BODY_BYTES) {
      return "too_large";
    }
  }

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PUBLIC_API_BODY_BYTES) {
    return "too_large";
  }
  return bytes;
}

function sanitizeForwardedRequest(request: Request, body: ArrayBuffer | null): Request {
  const headers = new Headers(request.headers);
  for (const headerName of STRIPPED_INBOUND_HEADERS) {
    headers.delete(headerName);
  }
  return new Request(request.url, {
    method: request.method,
    headers,
    body,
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
    return handleAuthRequest(request, env);
  }

  const allowedMethods = PUBLIC_API_ROUTE_METHODS.get(pathname);
  if (allowedMethods) {
    if (!allowedMethods.includes(request.method)) {
      return jsonError(405, "method_not_allowed", "Método HTTP não permitido para esta rota.", {
        allow: allowedMethods.join(", "),
      });
    }

    const body = await readBoundedBody(request);
    if (body === "too_large") {
      return jsonError(
        413,
        "payload_too_large",
        "Corpo da requisição excede o limite permitido pela API.",
      );
    }

    if (!env.API_SERVICE) {
      return jsonError(
        503,
        "api_service_unavailable",
        "API de conta indisponível no momento. A prática como visitante continua funcionando.",
      );
    }

    try {
      const upstream = sanitizeForwardedRequest(request, body);
      const response = await env.API_SERVICE.fetch(upstream);
      const headers = new Headers(response.headers);
      headers.set("cache-control", "no-store");
      headers.set("x-content-type-options", "nosniff");
      headers.set("cross-origin-resource-policy", "same-origin");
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
