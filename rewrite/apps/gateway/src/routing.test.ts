import { describe, expect, test } from "vitest";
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

describe("public gateway Worker routing and boundary enforcement", () => {
  test("forwards allowlisted public API routes to API_SERVICE and strips spoofed internal headers", async () => {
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
      new Request("https://cappyo.example/api/v1/health", {
        method: "GET",
        headers: {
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

  test("keeps /api/auth/* isolated from the Rust API service binding", async () => {
    const assets = makeFetcher(() => new Response("asset-html"));
    const api = makeFetcher(() => new Response("should-not-run", { status: 200 }));
    const env: GatewayEnv = { ASSETS: assets.fetcher, API_SERVICE: api.fetcher };

    const response = await handleGatewayRequest(
      new Request("https://cappyo.example/api/auth/callback/google", { method: "GET" }),
      env,
    );

    expect(response.status).toBe(501);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ code: "auth_not_configured" });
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
});
