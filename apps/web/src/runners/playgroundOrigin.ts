export function resolveIsolatedPlaygroundOrigin(): string | undefined {
  const configured =
    typeof import.meta !== "undefined" &&
    typeof import.meta.env?.["VITE_PLAYGROUND_ORIGIN"] === "string"
      ? import.meta.env["VITE_PLAYGROUND_ORIGIN"].trim()
      : "";

  let candidate = configured;
  if (!candidate && typeof window !== "undefined") {
    const { hostname } = window.location;
    if (hostname === "127.0.0.1" || hostname === "localhost") {
      candidate = `http://${hostname}:8791`;
    }
  }

  if (!candidate) {
    return undefined;
  }

  try {
    const parsed = new URL(candidate);
    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      return undefined;
    }
    return parsed.origin;
  } catch {
    return undefined;
  }
}
