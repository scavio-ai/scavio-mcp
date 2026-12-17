// Whether an authorization request's redirect_uri matches one the client registered.
//
// Exact match, plus the native-app rule of RFC 8252 section 7.3: for a loopback
// redirect (http on 127.0.0.1, [::1] or localhost) the port is chosen when the app
// starts listening, so it is ignored; scheme, host, path and query must still match.
//
// Codex depends on this: its client metadata document registers
// http://127.0.0.1/callback with no port, then signs in on a random one
// (http://127.0.0.1:53682/callback). Exact matching rejected every Codex sign-in
// with "Unregistered redirect_uri" until 2026-12-17.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

function loopback(uri: string): URL | null {
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

export function redirectUriAllowed(registered: ReadonlyArray<string | URL>, requested: string): boolean {
  const uris = registered.map((u) => u.toString());
  if (uris.includes(requested)) return true;

  const req = loopback(requested);
  if (!req) return false;
  return uris.some((uri) => {
    const reg = loopback(uri);
    return (
      reg !== null &&
      reg.hostname === req.hostname &&
      reg.pathname === req.pathname &&
      reg.search === req.search
    );
  });
}
