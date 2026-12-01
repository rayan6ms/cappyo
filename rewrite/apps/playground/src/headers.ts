interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface PlaygroundEnv {
  ASSETS: AssetFetcher;
}

export const PLAYGROUND_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'none'",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function withPlaygroundHeaders(response: Response, pathname: string): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", PLAYGROUND_CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (pathname === "/sandbox.html" || pathname === "/") {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handlePlaygroundRequest(
  request: Request,
  env: PlaygroundEnv,
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method !== "GET" && request.method !== "HEAD") {
    return withPlaygroundHeaders(
      Response.json({ error: "method_not_allowed" }, { status: 405 }),
      url.pathname,
    );
  }

  if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
    return withPlaygroundHeaders(
      Response.json({ error: "not_found" }, { status: 404 }),
      url.pathname,
    );
  }

  const assetResponse = await env.ASSETS.fetch(request);
  return withPlaygroundHeaders(assetResponse, url.pathname);
}
