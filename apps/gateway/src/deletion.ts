import type { GatewayEnv } from "./routing";

interface IdentityStatement {
  bind(...values: unknown[]): IdentityStatement;
  run(): Promise<unknown>;
}

export interface IdentityDbClient {
  prepare(query: string): IdentityStatement;
  batch(statements: IdentityStatement[]): Promise<unknown[]>;
}

export interface DeletionJobSummary {
  userId: string;
  status: string;
  learningCleanedAt: string | null;
  identityCleanedAt: string | null;
}

export interface DeletionStepOutcome {
  userId: string;
  learningCleaned: boolean;
  identityCleaned: boolean;
  completed: boolean;
}

function isDeletionJobSummary(value: unknown): value is DeletionJobSummary {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof DeletionJobSummary, unknown>>;
  return typeof candidate.userId === "string" && typeof candidate.status === "string";
}

function isPendingDeletionsPayload(value: unknown): value is { jobs: DeletionJobSummary[] } {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { jobs?: unknown };
  return Array.isArray(candidate.jobs) && candidate.jobs.every(isDeletionJobSummary);
}

export async function revokeIdentitySessions(db: IdentityDbClient, userId: string): Promise<void> {
  await db.prepare("DELETE FROM session WHERE userId = ?1").bind(userId).run();
}

async function cleanupIdentityUser(db: IdentityDbClient, userId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM session WHERE userId = ?1").bind(userId),
    db.prepare("DELETE FROM account WHERE userId = ?1").bind(userId),
    db.prepare("DELETE FROM user WHERE id = ?1").bind(userId),
  ]);
}

export async function startInternalDeletionJob(
  userId: string,
  env: GatewayEnv,
): Promise<DeletionJobSummary> {
  if (!env.API_SERVICE) {
    throw new Error("API_SERVICE binding is required to start account deletion.");
  }
  const res = await env.API_SERVICE.fetch(
    "https://internal.cappyo/internal/account-deletion/start",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId }),
    },
  );
  if (!res.ok) {
    throw new Error(`Internal deletion start failed with status ${String(res.status)}`);
  }
  const body: unknown = await res.json();
  if (!isDeletionJobSummary(body)) {
    throw new Error("Unexpected response from internal account-deletion/start.");
  }
  return body;
}

export async function processAccountDeletionJob(
  userId: string,
  env: GatewayEnv,
): Promise<DeletionStepOutcome> {
  if (!env.API_SERVICE || !env.IDENTITY_DB) {
    return {
      userId,
      learningCleaned: false,
      identityCleaned: false,
      completed: false,
    };
  }

  let learningCleaned = false;
  let identityCleaned = false;
  let completed = false;

  const learningRes = await env.API_SERVICE.fetch(
    "https://internal.cappyo/internal/account-deletion/cleanup-learning",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId }),
    },
  );
  if (!learningRes.ok) {
    return { userId, learningCleaned: false, identityCleaned: false, completed: false };
  }
  learningCleaned = true;

  await cleanupIdentityUser(env.IDENTITY_DB, userId);
  identityCleaned = true;

  const confirmRes = await env.API_SERVICE.fetch(
    "https://internal.cappyo/internal/account-deletion/confirm-identity",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId }),
    },
  );
  if (confirmRes.ok) {
    const confirmed: unknown = await confirmRes.json();
    if (isDeletionJobSummary(confirmed) && confirmed.status === "completed") {
      completed = true;
    }
  }

  return { userId, learningCleaned, identityCleaned, completed };
}

export async function runPendingAccountDeletionSweep(
  env: GatewayEnv,
): Promise<DeletionStepOutcome[]> {
  if (!env.API_SERVICE || !env.IDENTITY_DB) {
    return [];
  }

  const pendingRes = await env.API_SERVICE.fetch(
    "https://internal.cappyo/internal/account-deletion/pending",
    { method: "GET" },
  );
  if (!pendingRes.ok) {
    return [];
  }

  const body: unknown = await pendingRes.json();
  if (!isPendingDeletionsPayload(body)) {
    return [];
  }

  const outcomes: DeletionStepOutcome[] = [];
  for (const job of body.jobs) {
    try {
      outcomes.push(await processAccountDeletionJob(job.userId, env));
    } catch {
      outcomes.push({
        userId: job.userId,
        learningCleaned: false,
        identityCleaned: false,
        completed: false,
      });
    }
  }
  return outcomes;
}
