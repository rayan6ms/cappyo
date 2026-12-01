import { describe, expect, test } from "vitest";
import {
  API_TOKEN_AUDIENCE,
  API_TOKEN_ISSUER,
  API_TOKEN_TTL_SECONDS,
  mintSignedApiToken,
} from "./apiToken";
import { handleGatewayRequest, type GatewayEnv, type GatewayFetcher } from "./routing";

function makeFetcher(handler: (request: Request) => Response | Promise<Response>): {
  fetcher: GatewayFetcher;
  calls: Request[];
} {
  const calls: Request[] = [];
  const fetcher: GatewayFetcher = {
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const req = input instanceof Request ? input : new Request(input, init);
      calls.push(req);
      return handler(req);
    },
  };
  return { fetcher, calls };
}

function decodeBase64UrlJson(part: string): unknown {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return JSON.parse(atob(padded));
}

describe("public gateway Worker routing and boundary enforcement", () => {
  test("forwards allowlisted public API routes (/api/v1/health and /api/v1/me), preserves Authorization, and strips spoofed internal headers", async () => {
    const assets = makeFetcher(() => new Response("asset-html"));
    const api = makeFetcher(
      () =>
        new Response(JSON.stringify({ status: "ok", service: "cappyo-api" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: api.fetcher };

    const response = await handleGatewayRequest(
      new Request("https://cappyo.example/api/v1/me", {
        method: "GET",
        headers: {
          authorization: "Bearer signed-jwt-token",
          "x-cappyo-internal": "1",
          "x-cappyo-verified-user": "spoofed-user",
          "x-cappyo-actor-id": "spoofed-actor",
          accept: "application/json",
        },
      }),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(api.calls).toHaveLength(1);
    expect(assets.calls).toHaveLength(0);
    const forwarded = api.calls[0];
    expect(forwarded?.headers.get("authorization")).toBe("Bearer signed-jwt-token");
    expect(forwarded?.headers.get("x-cappyo-internal")).toBeNull();
    expect(forwarded?.headers.get("x-cappyo-verified-user")).toBeNull();
    expect(forwarded?.headers.get("x-cappyo-actor-id")).toBeNull();
    expect(forwarded?.headers.get("accept")).toBe("application/json");
  });

  test("blocks internal and unknown API routes at the public gateway without calling API_SERVICE", async () => {
    const assets = makeFetcher(() => new Response("asset-html"));
    const api = makeFetcher(() => new Response("should-not-run", { status: 200 }));
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: api.fetcher };

    for (const path of [
      "/api/internal/maintenance/status",
      "/api/v1/internal/cleanup",
      "/api/v1/unknown",
      "/api",
    ]) {
      const response = await handleGatewayRequest(
        new Request(`https://cappyo.example${path}`, { method: "GET" }),
        env,
      );
      expect(response.status).toBe(404);
      const body: unknown = await response.json();
      expect(body).toMatchObject({ code: "route_not_found" });
    }

    expect(api.calls).toHaveLength(0);
    expect(assets.calls).toHaveLength(0);
  });

  test("keeps /api/auth/* isolated from the Rust API service binding and reports unconfigured auth cleanly", async () => {
    const assets = makeFetcher(() => new Response("asset-html"));
    const api = makeFetcher(() => new Response("should-not-run", { status: 200 }));
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: api.fetcher };

    const providersRes = await handleGatewayRequest(
      new Request("https://cappyo.example/api/auth/providers", { method: "GET" }),
      env,
    );
    expect(providersRes.status).toBe(200);
    expect(await providersRes.json()).toEqual({
      authConfigured: false,
      googleEnabled: false,
      apiTokenConfigured: false,
    });

    const callbackRes = await handleGatewayRequest(
      new Request("https://cappyo.example/api/auth/callback/google", { method: "GET" }),
      env,
    );
    expect(callbackRes.status).toBe(503);
    expect(await callbackRes.json()).toMatchObject({ code: "auth_not_configured" });
    expect(api.calls).toHaveLength(0);
  });

  test("rejects disallowed HTTP methods on /api/v1/health before calling API_SERVICE", async () => {
    const assets = makeFetcher(() => new Response("asset-html"));
    const api = makeFetcher(() => new Response("should-not-run", { status: 200 }));
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: api.fetcher };

    const response = await handleGatewayRequest(
      new Request("https://cappyo.example/api/v1/health", { method: "POST" }),
      env,
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(api.calls).toHaveLength(0);
  });

  test("keeps static assets working when API_SERVICE is unavailable or failing", async () => {
    const assets = makeFetcher(
      () =>
        new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } }),
    );
    const brokenApi = makeFetcher(() => {
      throw new Error("service binding offline");
    });
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: brokenApi.fetcher };

    const apiResponse = await handleGatewayRequest(
      new Request("https://cappyo.example/api/v1/health"),
      env,
    );
    expect(apiResponse.status).toBe(503);

    const lessonResponse = await handleGatewayRequest(
      new Request("https://cappyo.example/cursos/sql/licoes/sql-intro-01"),
      env,
    );
    expect(lessonResponse.status).toBe(200);
    expect(assets.calls).toHaveLength(1);
  });

  test("mints 5-minute HS256 signed API tokens with issuer, audience, subject, session, and expiry", async () => {
    const secret = "test-signing-secret-must-be-at-least-32-chars-long";
    const now = 1_796_120_000;
    const minted = await mintSignedApiToken(
      {
        userId: "user-123",
        sessionId: "session-456",
        email: "learner@example.com",
        name: "Ana Costa",
      },
      secret,
      now,
    );

    expect(minted.expiresInSeconds).toBe(API_TOKEN_TTL_SECONDS);
    expect(minted.expiresAt).toBe(new Date((now + 300) * 1000).toISOString());

    const parts = minted.token.split(".");
    expect(parts).toHaveLength(3);
    const header = decodeBase64UrlJson(parts[0] ?? "");
    const payload = decodeBase64UrlJson(parts[1] ?? "");

    expect(header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(payload).toEqual({
      iss: API_TOKEN_ISSUER,
      aud: API_TOKEN_AUDIENCE,
      sub: "user-123",
      sid: "session-456",
      iat: now,
      exp: now + 300,
      email: "learner@example.com",
      name: "Ana Costa",
    });

    await expect(
      mintSignedApiToken({ userId: "user-123", sessionId: "session-456" }, "too-short"),
    ).rejects.toThrow(/at least 32 characters/);
  });
});
