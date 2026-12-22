import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";

const SECRET = "test-secret-0123456789abcdef0123456789abcdef";
process.env.MCP_AUTH_SECRET = SECRET;
const { authApp } = await import("../src/auth/routes.js");
const { PendingSessionStore } = await import("../src/auth/stores.js");
const { clientMetadataUrl, fetchClientMetadata, isPublicAddress } = await import("../src/auth/cimd.js");

const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function startSignIn(name: string, redirect: string, extra: Record<string, string> = {}) {
  const reg = await authApp.request("/register", json({ client_name: name, redirect_uris: [redirect] }));
  assert.equal(reg.status, 201);
  const { client_id } = (await reg.json()) as { client_id: string };
  const query = new URLSearchParams({ client_id, redirect_uri: redirect, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", ...extra });
  const res = await authApp.request(`/authorize?${query}`);
  const page = new URL(res.headers.get("location") ?? "https://none.example");
  return { client_id, res, page, session: page.searchParams.get("session") ?? "" };
}
const consent = async (session: string) => (await authApp.request(`/oauth/session?session=${session}`)).json();

test("a look-alike app is shown with its real address and is not known", async () => {
  const { session } = await startSignIn("Claude", "https://attacker.example/cb");
  assert.deepEqual(await consent(session), { client_name: "Claude", redirect_host: "attacker.example", local: false, known: false });
});

test("an address dressed up as a known one is not known", async () => {
  for (const uri of ["https://claude.ai@attacker.example/cb", "https://claude.ai.attacker.example/cb", "https://evil.claude.ai/cb", "https://claude.ai:8443/cb"]) {
    const info = (await consent((await startSignIn("Claude", uri)).session)) as { redirect_host: string; known: boolean };
    assert.equal(info.known, false, uri);
  }
});

test("known apps and apps on the customer's computer are told apart", async () => {
  assert.deepEqual(await consent((await startSignIn("Claude", "https://claude.ai/api/mcp/auth_callback")).session),
    { client_name: "Claude", redirect_host: "claude.ai", local: false, known: true });
  assert.deepEqual(await consent((await startSignIn("Codex", "http://127.0.0.1:5555/callback")).session),
    { client_name: "Codex", redirect_host: "127.0.0.1:5555", local: true, known: false });
});

test("only the dashboard may read a session from a browser, and an unknown one is 404", async () => {
  const { session } = await startSignIn("Claude", "https://claude.ai/cb");
  const res = await authApp.request(`/oauth/session?session=${session}`, { headers: { Origin: "https://dashboard.scavio.dev" } });
  assert.equal(res.headers.get("access-control-allow-origin"), "https://dashboard.scavio.dev");
  assert.equal((await authApp.request("/oauth/session?session=nope")).status, 404);
});

test("sign-in still works end to end after the page has read the session", async () => {
  const { client_id, session } = await startSignIn("Claude", "https://claude.ai/cb", { state: "abc" });
  await consent(session);
  const payload = Buffer.from(JSON.stringify({ key: "sk_test", sid: session, exp: Date.now() + 60_000 })).toString("base64url");
  const token = `${payload}.${createHmac("sha256", SECRET).update(payload).digest("base64url")}`;
  const back = new URL((await authApp.request(`/oauth/callback?session=${session}&token=${token}`)).headers.get("location")!);
  assert.equal(back.origin, "https://claude.ai");
  assert.equal(back.searchParams.get("state"), "abc");
  const body = new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: VERIFIER, client_id });
  const issued = await authApp.request("/token", { method: "POST", body });
  assert.equal(issued.status, 200);
  assert.equal(((await issued.json()) as { access_token: string }).access_token, "sk_test");
  assert.equal((await authApp.request(`/oauth/session?session=${session}`)).status, 404);
});

test("large bodies, states and challenges are refused", async () => {
  const big = "x".repeat(70 * 1024);
  assert.equal((await authApp.request("/register", json({ redirect_uris: ["https://a.example/"], client_name: big }))).status, 413);
  assert.equal((await authApp.request("/authorize", { method: "POST", body: new URLSearchParams({ state: big }) })).status, 413);
  assert.equal((await startSignIn("A", "https://a.example/cb", { state: "s".repeat(9000) })).res.status, 400);
  const { page } = await startSignIn("A", "https://a.example/cb", { code_challenge: "c".repeat(200) });
  assert.equal(page.searchParams.get("error"), "invalid_request");
});

test("sessions have a ceiling; the newest stay", () => {
  const store = new PendingSessionStore();
  const data = { clientId: "c", clientName: "n", redirectUri: "https://a.example/", codeChallenge: CHALLENGE, scopes: [] };
  const ids = Array.from({ length: 5_010 }, () => store.create(data));
  assert.equal(store.peek(ids[0]!), null);
  assert.ok(store.peek(ids[10]!));
  assert.ok(store.peek(ids.at(-1)!));
});

test("client id URLs reach public hosts only", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.1.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:a00:1", "64:ff9b::a00:1", "2002:a00:1::", "nonsense"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["1.1.1.1", "104.18.32.47", "2606:4700::1111"]) assert.equal(isPublicAddress(ip), true, ip);
  for (const url of ["http://a.example/x", "https://169.254.169.254/x", "https://[::1]/x", "https://0x7f.1/x", "https://u:p@a.example/x"]) {
    assert.equal(clientMetadataUrl(url), null, url);
  }
  assert.ok(clientMetadataUrl("https://chatgpt.com/oauth/codex/client.json"));
  assert.equal(await fetchClientMetadata("https://localhost/client.json"), null);
});

test("Google's sign-in hosts (live, sandbox, test) are known apps", async () => {
  const { consentInfo } = await import("../src/auth/consent.js");
  for (const host of ["oauth-redirect", "oauth-redirect-sandbox", "oauth-redirect-test"]) {
    assert.equal(consentInfo("Gemini", `https://${host}.googleusercontent.com/r/app-scavio`).known, true, host);
  }
  assert.equal(consentInfo("Gemini", "https://evil.googleusercontent.com/r/x").known, false);
  assert.equal(consentInfo("Gemini", "http://oauth-redirect.googleusercontent.com/r/x").known, false);
});
