import { describe, expect, test } from "vitest";
import {
  createCappyoApiClient,
  fetchApiHealth,
  fetchAuthenticatedUser,
  submitCheckpointToServer,
} from "./client";

describe("generated OpenAPI client", () => {
  test("parses typed 200 health responses", async () => {
    const client = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            service: "cappyo-api",
            apiVersion: "v1",
            d1Ready: true,
            expectedTables: ["learner_profiles"],
            presentTables: ["learner_profiles"],
            missingTables: [],
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    });

    const outcome = await fetchApiHealth(client);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.data.service).toBe("cappyo-api");
      expect(outcome.data.d1Ready).toBe(true);
    }
  });

  test("maps structured 503 API errors and network failures safely", async () => {
    const errorClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () =>
        new Response(
          JSON.stringify({
            code: "learning_db_unavailable",
            message: "Serviço de dados de aprendizagem indisponível no momento.",
          }),
          {
            status: 503,
            headers: { "content-type": "application/json" },
          },
        ),
    });

    const errorOutcome = await fetchApiHealth(errorClient);
    expect(errorOutcome).toEqual({
      ok: false,
      status: 503,
      code: "learning_db_unavailable",
      message: "Serviço de dados de aprendizagem indisponível no momento.",
    });

    const offlineClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () => {
        throw new Error("offline");
      },
    });
    const offlineOutcome = await fetchApiHealth(offlineClient);
    expect(offlineOutcome.ok).toBe(false);
    if (!offlineOutcome.ok) {
      expect(offlineOutcome.code).toBe("network_unavailable");
    }
  });

  test("sends Bearer token to /api/v1/me and handles 200 and 401 responses", async () => {
    let seenAuthHeader: string | null = null;
    const okClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async (request) => {
        seenAuthHeader = request.headers.get("authorization");
        return new Response(
          JSON.stringify({
            userId: "user-123",
            sessionId: "session-456",
            email: "ana@example.com",
            name: "Ana",
            tokenIssuedAt: 1_796_120_000,
            tokenExpiresAt: 1_796_120_300,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const okOutcome = await fetchAuthenticatedUser("signed.jwt.token", okClient);
    expect(seenAuthHeader).toBe("Bearer signed.jwt.token");
    expect(okOutcome.ok).toBe(true);
    if (okOutcome.ok) {
      expect(okOutcome.data.userId).toBe("user-123");
      expect(okOutcome.data.sessionId).toBe("session-456");
    }

    const expiredClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () =>
        new Response(
          JSON.stringify({
            code: "expired_auth_token",
            message: "Token de autenticação expirado.",
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
    });
    const expiredOutcome = await fetchAuthenticatedUser("expired.jwt.token", expiredClient);
    expect(expiredOutcome).toEqual({
      ok: false,
      status: 401,
      code: "expired_auth_token",
      message: "Token de autenticação expirado.",
    });
  });

  test("submits versioned checkpoints and surfaces 200 XP awards and 409 retired/conflict errors", async () => {
    const okClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () =>
        new Response(
          JSON.stringify({
            submissionId: "sub-1",
            exerciseId: "js-fundamentos-01-checkpoint",
            exerciseVersion: 2,
            passed: true,
            feedback: "Checkpoint verificado!",
            xpAwarded: 25,
            verifiedXpTotal: 25,
            firstAward: true,
            replayed: false,
            verifiedCompleted: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });

    const okOutcome = await submitCheckpointToServer(
      "signed.jwt",
      {
        submissionId: "sub-1",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 2,
        answer: "b",
      },
      okClient,
    );
    expect(okOutcome.ok).toBe(true);
    if (okOutcome.ok) {
      expect(okOutcome.data.xpAwarded).toBe(25);
      expect(okOutcome.data.firstAward).toBe(true);
    }

    const retiredClient = createCappyoApiClient({
      baseUrl: "https://cappyo.example",
      fetch: async () =>
        new Response(
          JSON.stringify({
            code: "exercise_version_retired",
            message: "Esta versão do checkpoint foi aposentada.",
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
    });
    const retiredOutcome = await submitCheckpointToServer(
      "signed.jwt",
      {
        submissionId: "sub-old",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 1,
        answer: "b",
      },
      retiredClient,
    );
    expect(retiredOutcome).toEqual({
      ok: false,
      status: 409,
      code: "exercise_version_retired",
      message: "Esta versão do checkpoint foi aposentada.",
    });
  });
});
