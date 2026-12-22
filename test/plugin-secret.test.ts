import test from "node:test";
import assert from "node:assert/strict";
import { ScavioClient } from "../src/lib/client.js";
import { HOSTS } from "../src/hosts/index.js";

async function headerSent(client: ScavioClient): Promise<string | null> {
  const real = globalThis.fetch;
  let seen: string | null = null;
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    seen = new Headers(init.headers).get("x-scavio-plugin");
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    await client.post("/api/v2/google", { query: "x" });
  } finally {
    globalThis.fetch = real;
  }
  return seen;
}

test("the plugin secret is sent only when the client was given one", async () => {
  assert.equal(await headerSent(new ScavioClient("sk_a", "scavio-mcp-chatgpt", "s3cret")), "s3cret");
  assert.equal(await headerSent(new ScavioClient("sk_b", "scavio-mcp-claude")), null);
  assert.equal(await headerSent(new ScavioClient("sk_c", "scavio-mcp-chatgpt", "")), null);
});

test("only the ChatGPT plugin gets more calls at once than the plan allows", () => {
  assert.deepEqual(HOSTS.filter((h) => h.moreCallsAtOnce).map((h) => h.id), ["chatgpt"]);
});
