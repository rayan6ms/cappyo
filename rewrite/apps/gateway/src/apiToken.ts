export const API_TOKEN_ISSUER = "cappyo-auth";
export const API_TOKEN_AUDIENCE = "cappyo-api";
export const API_TOKEN_TTL_SECONDS = 300;
const MIN_SECRET_LENGTH = 32;

export interface ApiTokenClaimsInput {
  userId: string;
  sessionId: string;
  email?: string | null;
  name?: string | null;
}

export interface MintedApiToken {
  token: string;
  expiresAt: string;
  expiresInSeconds: number;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeJsonPart(value: Record<string, unknown>): string {
  return toBase64Url(encoder.encode(JSON.stringify(value)));
}

export async function mintSignedApiToken(
  claims: ApiTokenClaimsInput,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<MintedApiToken> {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error("API_TOKEN_SIGNING_SECRET must be at least 32 characters.");
  }
  if (!claims.userId.trim() || !claims.sessionId.trim()) {
    throw new Error("API token claims require non-empty userId and sessionId.");
  }

  const headerPart = encodeJsonPart({ alg: "HS256", typ: "JWT" });
  const expSeconds = nowSeconds + API_TOKEN_TTL_SECONDS;
  const payload: Record<string, unknown> = {
    iss: API_TOKEN_ISSUER,
    aud: API_TOKEN_AUDIENCE,
    sub: claims.userId,
    sid: claims.sessionId,
    iat: nowSeconds,
    exp: expSeconds,
  };
  if (claims.email) {
    payload.email = claims.email;
  }
  if (claims.name) {
    payload.name = claims.name;
  }

  const payloadPart = encodeJsonPart(payload);
  const signingInput = `${headerPart}.${payloadPart}`;

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(signingInput));
  const signaturePart = toBase64Url(new Uint8Array(signatureBuffer));

  return {
    token: `${signingInput}.${signaturePart}`,
    expiresAt: new Date(expSeconds * 1000).toISOString(),
    expiresInSeconds: API_TOKEN_TTL_SECONDS,
  };
}
