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
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export const PYTHON_BRIDGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "connect-src 'none'",
  "img-src 'none'",
  "style-src 'none'",
  "font-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export const PYTHON_WORKER_CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
].join("; ");

function selectPlaygroundCsp(pathname: string): string {
  if (pathname === "/python-bridge.html" || pathname === "/python-bridge.js") {
    return PYTHON_BRIDGE_CSP;
  }
  if (pathname === "/python.worker.js" || pathname.startsWith("/pyodide/")) {
    return PYTHON_WORKER_CSP;
  }
  return PLAYGROUND_CSP;
}

function withPlaygroundHeaders(response: Response, pathname: string): Response {
  const headers = new Headers(response.headers);
  headers.set("Content-Security-Policy", selectPlaygroundCsp(pathname));
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (pathname === "/sandbox.html" || pathname === "/python-bridge.html" || pathname === "/") {
    headers.set("Cache-Control", "no-store");
  } else if (pathname.startsWith("/pyodide/")) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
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
