import { test } from "node:test";
import assert from "node:assert/strict";
import { redirectUriAllowed } from "../src/auth/redirect.js";

// Codex's shared client metadata document (https://chatgpt.com/oauth/codex/client.json, read 2026-12-17).
const CODEX = ["http://127.0.0.1/callback", "http://localhost/callback"];

test("exact match is allowed", () => {
  assert.equal(redirectUriAllowed(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(redirectUriAllowed([new URL("http://localhost:8787/callback")], "http://localhost:8787/callback"), true);
});

test("loopback redirect may use any port (RFC 8252 7.3)", () => {
  assert.equal(redirectUriAllowed(CODEX, "http://127.0.0.1:53682/callback"), true);
  assert.equal(redirectUriAllowed(CODEX, "http://localhost:4321/callback"), true);
  assert.equal(redirectUriAllowed(["http://[::1]/cb"], "http://[::1]:9000/cb"), true);
  assert.equal(redirectUriAllowed(["http://127.0.0.1:1111/callback/abc"], "http://127.0.0.1:2222/callback/abc"), true);
});

test("loopback still needs the same host, path and query", () => {
  assert.equal(redirectUriAllowed(CODEX, "http://127.0.0.1:53682/other"), false);
  assert.equal(redirectUriAllowed(["http://127.0.0.1/callback"], "http://localhost:53682/callback"), false);
  assert.equal(redirectUriAllowed(["http://127.0.0.1/callback?a=1"], "http://127.0.0.1:5/callback?a=2"), false);
  assert.equal(redirectUriAllowed(["http://127.0.0.1/callback/abc"], "http://127.0.0.1:5/callback/xyz"), false);
});

test("non-loopback redirects never get the port exception", () => {
  assert.equal(redirectUriAllowed(["https://example.com/cb"], "https://example.com:8443/cb"), false);
  assert.equal(redirectUriAllowed(["http://example.com/cb"], "http://example.com:8080/cb"), false);
  assert.equal(redirectUriAllowed(["https://127.0.0.1/cb"], "https://127.0.0.1:9/cb"), false);
  assert.equal(redirectUriAllowed(CODEX, "http://evil.example/callback"), false);
  assert.equal(redirectUriAllowed(CODEX, "not a url"), false);
});

// Perplexity custom/marketplace connector callbacks (help center "Adding Custom Remote Connectors", read 2026-12-17).
test("Perplexity callbacks pass exact match and nothing near them does", () => {
  const PPLX = ["https://www.perplexity.ai/rest/connections/oauth_callback"];
  const PPLX_ENT = ["https://enterprise.perplexity.ai/rest/connections/oauth_callback"];
  assert.equal(redirectUriAllowed(PPLX, PPLX[0]), true);
  assert.equal(redirectUriAllowed(PPLX_ENT, PPLX_ENT[0]), true);
  assert.equal(redirectUriAllowed(PPLX, PPLX_ENT[0]), false);
  assert.equal(redirectUriAllowed(PPLX, "https://www.perplexity.ai/rest/connections/oauth_callback/x"), false);
});

// OpenBot's client metadata document (https://openbot.run/oauth/mcp-client.json, read 2026-12-17)
// registers http://127.0.0.1:28417/mcp-auth; on a busy port its listener moves to another one,
// and a sign-in on the same computer tries /callback first (docs/architecture/integrations.md).
test("OpenBot loopback callbacks pass on any port, other paths do not", () => {
  const OPENBOT = ["http://127.0.0.1:28417/mcp-auth"];
  assert.equal(redirectUriAllowed(OPENBOT, "http://127.0.0.1:28417/mcp-auth"), true);
  assert.equal(redirectUriAllowed(OPENBOT, "http://127.0.0.1:28418/mcp-auth"), true);
  assert.equal(redirectUriAllowed(OPENBOT, "http://127.0.0.1:28417/callback"), false);
  assert.equal(redirectUriAllowed(["http://127.0.0.1:28417/callback"], "http://127.0.0.1:28417/callback"), true);
  assert.equal(redirectUriAllowed(OPENBOT, "openbot://mcp-auth"), false);
});

// Grok Build's fixed callbacks (docs.grok.com/build/agents-window/mcp, read 2026-12-17): the
// desktop app registers both by DCR and may send the provider either one.
test("Grok Build callbacks pass exact match, nothing near them does", () => {
  const GROK = ["https://www.cursor.com/agents/mcp/oauth/callback", "http://localhost:8787/callback"];
  assert.equal(redirectUriAllowed(GROK, GROK[0]), true);
  assert.equal(redirectUriAllowed(GROK, GROK[1]), true);
  assert.equal(redirectUriAllowed(GROK, "http://localhost:51234/callback"), true);
  assert.equal(redirectUriAllowed(GROK, "https://cursor.com/agents/mcp/oauth/callback"), false);
  assert.equal(redirectUriAllowed(GROK, "https://www.cursor.com/agents/mcp/oauth/callback/x"), false);
  assert.equal(redirectUriAllowed(GROK, "http://127.0.0.1:8787/callback"), false);
});
