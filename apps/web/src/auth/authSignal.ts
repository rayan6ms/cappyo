import { createSignal } from "solid-js";
import type { AuthenticatedUserResponse } from "../api/client";

export interface SignedInSessionState {
  status: "guest" | "loading" | "authenticated";
  user: AuthenticatedUserResponse | undefined;
  tokenExpiresAt: string | undefined;
  errorMessage: string | undefined;
}

let inMemoryToken: { token: string; expiresAtMs: number } | undefined;

const [authState, setAuthState] = createSignal<SignedInSessionState>({
  status: "guest",
  user: undefined,
  tokenExpiresAt: undefined,
  errorMessage: undefined,
});

export function setInMemoryApiToken(
  next: { token: string; expiresAtMs: number } | undefined,
): void {
  inMemoryToken = next;
}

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

export function getAuthState(): SignedInSessionState {
  return authState();
}

export { setAuthState };
