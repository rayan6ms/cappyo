import { afterEach, describe, expect, test } from "vitest";
import {
  clearInMemorySession,
  getAuthState,
  getInMemoryApiToken,
  hydrateSessionIfHinted,
  refreshSignedInSession,
  signOutAccount,
} from "./sessionStore";

afterEach(() => {
  clearInMemorySession();
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = "cappyo_session_hint=; Max-Age=0; Path=/";
});

describe("in-memory browser session store", () => {
  test("makes zero network calls for anonymous guests without a session hint cookie", async () => {
    let fetchCount = 0;
    const result = await hydrateSessionIfHinted(async () => {
      fetchCount += 1;
      return new Response(null, { status: 500 });
    });

    expect(result).toBe(false);
    expect(fetchCount).toBe(0);
    expect(getAuthState().status).toBe("guest");
    expect(getInMemoryApiToken()).toBeUndefined();
  });

  test("keeps short-lived API token strictly in memory, honors expiry, and clears on sign-out", async () => {
    const expiresAt = new Date(Date.now() + 300_000).toISOString();
    const calls: string[] = [];

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push(url);
      if (url.endsWith("/api/auth/api-token")) {
        return new Response(
          JSON.stringify({
            token: "header.payload.signature",
            expiresAt,
            expiresInSeconds: 300,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/me")) {
        return new Response(
          JSON.stringify({
            userId: "user-abc",
            sessionId: "sess-xyz",
            email: "maria@example.com",
            name: "Maria",
            tokenIssuedAt: Math.floor(Date.now() / 1000),
            tokenExpiresAt: Math.floor(Date.parse(expiresAt) / 1000),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/api/auth/sign-out")) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    };

    const hydrated = await refreshSignedInSession(mockFetch);
    expect(hydrated).toBe(true);
    expect(getAuthState().status).toBe("authenticated");
    expect(getAuthState().user?.userId).toBe("user-abc");
    expect(getInMemoryApiToken()).toBe("header.payload.signature");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // Token must become unavailable once its expiry timestamp is reached
    expect(getInMemoryApiToken(Date.parse(expiresAt) + 1)).toBeUndefined();

    // Re-hydrate and verify sign-out immediately clears in-memory state and calls /api/auth/sign-out
    await refreshSignedInSession(mockFetch);
    expect(getInMemoryApiToken()).toBe("header.payload.signature");
    await signOutAccount(mockFetch);
    expect(getInMemoryApiToken()).toBeUndefined();
    expect(getAuthState().status).toBe("guest");
    expect(calls.some((url) => url.endsWith("/api/auth/sign-out"))).toBe(true);
  });
});
