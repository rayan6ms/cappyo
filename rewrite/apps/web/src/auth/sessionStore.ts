import { createAuthClient } from "better-auth/client";
import { createSignal } from "solid-js";
import {
  createCappyoApiClient,
  fetchAuthenticatedUser,
  type AuthenticatedUserResponse,
} from "../api/client";

const SESSION_HINT_COOKIE = "cappyo_session_hint";

export interface AuthProviderAvailability {
  authConfigured: boolean;
  googleEnabled: boolean;
  apiTokenConfigured: boolean;
}

export interface SignedInSessionState {
  status: "guest" | "loading" | "authenticated";
  user: AuthenticatedUserResponse | undefined;
  tokenExpiresAt: string | undefined;
  errorMessage: string | undefined;
}

interface MintedTokenResponse {
  token: string;
  expiresAt: string;
  expiresInSeconds: number;
}

function isMintedTokenResponse(value: unknown): value is MintedTokenResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof MintedTokenResponse, unknown>>;
  return (
    typeof candidate.token === "string" &&
    candidate.token.length > 0 &&
    typeof candidate.expiresAt === "string" &&
    typeof candidate.expiresInSeconds === "number"
  );
}

function isProviderAvailability(value: unknown): value is AuthProviderAvailability {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof AuthProviderAvailability, unknown>>;
  return (
    typeof candidate.authConfigured === "boolean" &&
    typeof candidate.googleEnabled === "boolean" &&
    typeof candidate.apiTokenConfigured === "boolean"
  );
}

function hasSessionHintCookie(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  return document.cookie.split(";").some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`);
}

let inMemoryToken: { token: string; expiresAtMs: number } | undefined;

const [authState, setAuthState] = createSignal<SignedInSessionState>({
  status: "guest",
  user: undefined,
  tokenExpiresAt: undefined,
  errorMessage: undefined,
});

export function getInMemoryApiToken(nowMs = Date.now()): string | undefined {
  if (!inMemoryToken) {
    return undefined;
  }
  if (nowMs >= inMemoryToken.expiresAtMs) {
    inMemoryToken = undefined;
    return undefined;
  }
  return inMemoryToken.token;
}

export function clearInMemorySession(): void {
  inMemoryToken = undefined;
  setAuthState({
    status: "guest",
    user: undefined,
    tokenExpiresAt: undefined,
    errorMessage: undefined,
  });
}

export function getAuthState(): SignedInSessionState {
  return authState();
}

export async function fetchAuthProviders(
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<AuthProviderAvailability> {
  try {
    const response = await fetchImpl("/api/auth/providers", {
      method: "GET",
      credentials: "same-origin",
    });
    if (!response.ok) {
      return { authConfigured: false, googleEnabled: false, apiTokenConfigured: false };
    }
    const json: unknown = await response.json();
    if (isProviderAvailability(json)) {
      return json;
    }
    return { authConfigured: false, googleEnabled: false, apiTokenConfigured: false };
  } catch {
    return { authConfigured: false, googleEnabled: false, apiTokenConfigured: false };
  }
}

export async function refreshSignedInSession(
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<boolean> {
  setAuthState((prev) => ({
    ...prev,
    status: "loading",
    errorMessage: undefined,
  }));

  try {
    const tokenRes = await fetchImpl("/api/auth/api-token", {
      method: "POST",
      credentials: "same-origin",
    });
    if (!tokenRes.ok) {
      clearInMemorySession();
      return false;
    }

    const body: unknown = await tokenRes.json();
    if (!isMintedTokenResponse(body)) {
      clearInMemorySession();
      return false;
    }

    const expiresAtMs = Date.parse(body.expiresAt);
    if (Number.isNaN(expiresAtMs)) {
      clearInMemorySession();
      return false;
    }

    inMemoryToken = { token: body.token, expiresAtMs };

    const apiClient = createCappyoApiClient({
      fetch: (request) => fetchImpl(request),
    });
    const meOutcome = await fetchAuthenticatedUser(body.token, apiClient);
    if (!meOutcome.ok) {
      inMemoryToken = undefined;
      setAuthState({
        status: "guest",
        user: undefined,
        tokenExpiresAt: undefined,
        errorMessage: meOutcome.message,
      });
      return false;
    }

    setAuthState({
      status: "authenticated",
      user: meOutcome.data,
      tokenExpiresAt: body.expiresAt,
      errorMessage: undefined,
    });
    return true;
  } catch {
    inMemoryToken = undefined;
    setAuthState({
      status: "guest",
      user: undefined,
      tokenExpiresAt: undefined,
      errorMessage:
        "Não foi possível consultar a conta agora. As lições como visitante continuam disponíveis.",
    });
    return false;
  }
}

export async function hydrateSessionIfHinted(
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<boolean> {
  if (!hasSessionHintCookie()) {
    return false;
  }
  return refreshSignedInSession(fetchImpl);
}

export async function signInWithGoogle(): Promise<void> {
  setAuthState((prev) => ({
    ...prev,
    errorMessage: undefined,
  }));

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const authClient = createAuthClient({
    baseURL: origin,
    basePath: "/api/auth",
  });

  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: "/conta",
  });

  if (result.error) {
    setAuthState((prev) => ({
      ...prev,
      errorMessage:
        result.error.message ||
        "Login com Google indisponível neste ambiente. Você pode continuar praticando como visitante.",
    }));
  }
}

export async function signOutAccount(
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<void> {
  clearInMemorySession();

  try {
    await fetchImpl("/api/auth/sign-out", {
      method: "POST",
      credentials: "same-origin",
    });
  } catch {
    // In-memory state is already cleared; server session revocation will retry on next load if offline.
  }
}
