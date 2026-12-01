import { betterAuth } from "better-auth";
import { mintSignedApiToken } from "./apiToken";
import type { GatewayEnv } from "./routing";

const MIN_SECRET_LENGTH = 32;
const SESSION_HINT_COOKIE = "cappyo_session_hint";

function applyApiSecurityHeaders(headers: Headers): void {
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("vary", "Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site");
}

function isDisallowedCrossSiteApiRequest(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (!site) {
    return false;
  }
  return site !== "same-origin" && site !== "none";
}

function jsonResponse(
  status: number,
  payload: Record<string, unknown>,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  applyApiSecurityHeaders(headers);
  return new Response(JSON.stringify(payload), { status, headers });
}

function buildHintCookieHeader(isSecure: boolean, present: boolean): string {
  const parts = [
    `${SESSION_HINT_COOKIE}=${present ? "1" : ""}`,
    "Path=/",
    "SameSite=Lax",
    present ? `Max-Age=${String(60 * 60 * 24 * 7)}` : "Max-Age=0",
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function isGoogleConfigured(env: GatewayEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

function createGatewayAuth(env: GatewayEnv, requestOrigin: string) {
  if (
    !env.IDENTITY_DB ||
    !env.BETTER_AUTH_SECRET ||
    env.BETTER_AUTH_SECRET.length < MIN_SECRET_LENGTH
  ) {
    return undefined;
  }

  const baseURL = env.BETTER_AUTH_URL?.trim() || requestOrigin;
  const isSecure = baseURL.startsWith("https://");
  const googleEnabled = isGoogleConfigured(env);

  return betterAuth({
    database: env.IDENTITY_DB,
    baseURL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [baseURL],
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    socialProviders: googleEnabled
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
          },
        }
      : {},
    advanced: {
      useSecureCookies: isSecure,
    },
  });
}

export async function handleAuthRequest(request: Request, env: GatewayEnv): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const auth = createGatewayAuth(env, url.origin);
  const isSecure = (env.BETTER_AUTH_URL?.trim() || url.origin).startsWith("https://");

  if (pathname === "/api/auth/providers") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse(
        405,
        { code: "method_not_allowed", message: "Método HTTP não permitido para esta rota." },
        { allow: "GET, HEAD" },
      );
    }
    return jsonResponse(200, {
      authConfigured: Boolean(auth),
      googleEnabled: Boolean(auth) && isGoogleConfigured(env),
      apiTokenConfigured: Boolean(
        env.API_TOKEN_SIGNING_SECRET && env.API_TOKEN_SIGNING_SECRET.length >= MIN_SECRET_LENGTH,
      ),
    });
  }

  if (!auth) {
    return jsonResponse(503, {
      code: "auth_not_configured",
      message:
        "Autenticação indisponível neste ambiente. As lições como visitante continuam disponíveis.",
    });
  }

  if (pathname === "/api/auth/api-token") {
    if (isDisallowedCrossSiteApiRequest(request)) {
      return jsonResponse(403, {
        code: "cross_site_forbidden",
        message: "Requisição cross-site bloqueada para emissão de token.",
      });
    }

    if (request.method !== "POST") {
      return jsonResponse(
        405,
        { code: "method_not_allowed", message: "Use POST para emitir um token de API." },
        { allow: "POST" },
      );
    }

    const signingSecret = env.API_TOKEN_SIGNING_SECRET;
    if (!signingSecret || signingSecret.length < MIN_SECRET_LENGTH) {
      return jsonResponse(503, {
        code: "auth_not_configured",
        message: "Chave de assinatura da API não configurada neste ambiente.",
      });
    }

    const sessionResult = await auth.api.getSession({ headers: request.headers });
    if (!sessionResult?.session || !sessionResult.user) {
      const headers = new Headers();
      headers.append("set-cookie", buildHintCookieHeader(isSecure, false));
      return jsonResponse(
        401,
        {
          code: "session_required",
          message: "Sessão ativa necessária para emitir um token da API.",
        },
        headers,
      );
    }

    const minted = await mintSignedApiToken(
      {
        userId: sessionResult.user.id,
        sessionId: sessionResult.session.id,
        email: sessionResult.user.email,
        name: sessionResult.user.name,
      },
      signingSecret,
    );

    const headers = new Headers();
    headers.append("set-cookie", buildHintCookieHeader(isSecure, true));
    return jsonResponse(
      200,
      {
        token: minted.token,
        expiresAt: minted.expiresAt,
        expiresInSeconds: minted.expiresInSeconds,
        user: {
          id: sessionResult.user.id,
          email: sessionResult.user.email,
          name: sessionResult.user.name,
          image: sessionResult.user.image ?? null,
        },
      },
      headers,
    );
  }

  const response = await auth.handler(request);
  const headers = new Headers(response.headers);
  applyApiSecurityHeaders(headers);

  if (pathname === "/api/auth/sign-out") {
    headers.append("set-cookie", buildHintCookieHeader(isSecure, false));
  } else if (
    pathname === "/api/auth/callback/google" &&
    response.status >= 300 &&
    response.status < 400
  ) {
    headers.append("set-cookie", buildHintCookieHeader(isSecure, true));
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
