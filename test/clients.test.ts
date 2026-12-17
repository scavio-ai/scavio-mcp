import { test } from "node:test";
import assert from "node:assert/strict";
import { ClientStore } from "../src/auth/stores.js";

const SECRET = "test-secret-0123456789abcdef0123456789abcdef";
const GOOGLE = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-abc";
const meta = {
  redirect_uris: [GOOGLE],
  client_name: "Google",
  token_endpoint_auth_method: "none",
  grant_types: ["authorization_code"],
  software_statement: "not kept",
};

test("a registered client still resolves after a restart (a new store, same secret)", async () => {
  const reg = await new ClientStore(SECRET).registerClient(meta as never);
  assert.match(reg.client_id, /^scavio_c1\./);
  assert.equal((reg as Record<string, unknown>).software_statement, "not kept"); // echoed in the response

  const after = await new ClientStore(SECRET).getClient(reg.client_id);
  assert.ok(after);
  assert.deepEqual(after.redirect_uris, [GOOGLE]);
  assert.equal(after.client_name, "Google");
  assert.ok(reg.client_id.length < 255, `id is ${reg.client_id.length} chars`);
  assert.equal(after.client_id, reg.client_id);
  assert.equal(after.client_id_issued_at, reg.client_id_issued_at);
  assert.equal((after as Record<string, unknown>).software_statement, undefined);
});

test("a tampered or foreign-secret id is unknown", async () => {
  const reg = await new ClientStore(SECRET).registerClient(meta as never);
  const [prefix, payload, sig] = [reg.client_id.slice(0, 10), ...reg.client_id.slice(10).split(".")];
  const evil = Buffer.from(JSON.stringify({ r: ["https://evil.example/cb"], t: 1 })).toString("base64url");
  const fresh = new ClientStore(SECRET);
  assert.equal(await fresh.getClient(`${prefix}${evil}.${sig}`), undefined);
  assert.equal(await fresh.getClient(`${prefix}${payload}.${sig.slice(0, -2)}xx`), undefined);
  assert.equal(await fresh.getClient(`${prefix}${payload}`), undefined);
  assert.equal(await new ClientStore("another-secret-0123456789abcdef0123456789").getClient(reg.client_id), undefined);
});

test("without a secret, or with oversized metadata, ids stay memory-only as before", async () => {
  const noSecret = new ClientStore("");
  const a = await noSecret.registerClient(meta as never);
  assert.match(a.client_id, /^scavio_[0-9a-f]{32}$/);
  assert.ok(await noSecret.getClient(a.client_id));

  const store = new ClientStore(SECRET);
  const big = await store.registerClient({ ...meta, redirect_uris: Array(80).fill(GOOGLE) } as never);
  assert.match(big.client_id, /^scavio_[0-9a-f]{32}$/);
  assert.ok(await store.getClient(big.client_id));
  assert.equal(await new ClientStore(SECRET).getClient(big.client_id), undefined);
});

test("old random ids still resolve from the cache of the process that issued them", async () => {
  const store = new ClientStore("");
  const old = await store.registerClient(meta as never);
  assert.equal((await store.getClient(old.client_id))?.client_name, "Google");
  assert.equal(await new ClientStore(SECRET).getClient(old.client_id), undefined);
});

test("a long client name is capped in the id, not refused", async () => {
  const reg = await new ClientStore(SECRET).registerClient({ ...meta, client_name: "n".repeat(500) } as never);
  assert.match(reg.client_id, /^scavio_c1\./);
  assert.equal((await new ClientStore(SECRET).getClient(reg.client_id))?.client_name, "n".repeat(64));
});
