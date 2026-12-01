import { describe, expect, test } from "vitest";
import { createCappyoApiClient, fetchApiHealth } from "./client";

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
});
