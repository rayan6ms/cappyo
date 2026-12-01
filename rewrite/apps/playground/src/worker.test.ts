import { describe, expect, test } from "vitest";
import { handlePlaygroundRequest, PLAYGROUND_CSP, type PlaygroundEnv } from "./headers";

function createStubEnv(): PlaygroundEnv {
  return {
    ASSETS: {
      fetch(request: Request) {
        const url = new URL(request.url);
        if (url.pathname === "/sandbox.html") {
          return Promise.resolve(
            new Response("<!DOCTYPE html><title>Prévia</title>", {
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }),
          );
        }
        return Promise.resolve(new Response("Not found", { status: 404 }));
      },
    },
  };
}

describe("Isolated playground Worker headers and boundaries", () => {
  test("applies restrictive CSP, no-referrer, and CORP headers on sandbox assets", async () => {
    const response = await handlePlaygroundRequest(
      new Request("https://playground.cappyo.example/sandbox.html"),
      createStubEnv(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toBe(PLAYGROUND_CSP);
    expect(response.headers.get("Content-Security-Policy")).toContain("connect-src 'none'");
    expect(response.headers.get("Content-Security-Policy")).toContain("form-action 'none'");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-src 'self'");
    expect(response.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  test("rejects /api/* routes and non-GET/HEAD methods on the playground origin", async () => {
    const apiResponse = await handlePlaygroundRequest(
      new Request("https://playground.cappyo.example/api/v1/health"),
      createStubEnv(),
    );
    expect(apiResponse.status).toBe(404);

    const postResponse = await handlePlaygroundRequest(
      new Request("https://playground.cappyo.example/sandbox.html", { method: "POST" }),
      createStubEnv(),
    );
    expect(postResponse.status).toBe(405);
  });
});
