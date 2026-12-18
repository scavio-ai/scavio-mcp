import { test } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { repairArgs } from "../src/lib/repair-args.js";
import { buildToolSet, callTool, type RequestContext } from "../src/lib/tool-registry.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const ctx = (key: string, extra: Partial<RequestContext> = {}): RequestContext => ({
  client: new ScavioClient(key, "scavio-mcp-test"),
  source: "scavio-mcp-test",
  ...extra,
});
const text = (r: { content: unknown }) => (r.content as { text: string }[])[0].text;

/** Replace fetch for one test; every call is recorded with the key it carried. */
async function withFetch(reply: (key: string) => Promise<Response>, run: (calls: { key: string; body: unknown }[]) => Promise<void>) {
  const original = globalThis.fetch;
  const calls: { key: string; body: unknown }[] = [];
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    const key = (init.headers as Record<string, string>).Authorization.replace("Bearer ", "");
    calls.push({ key, body: init.body ? JSON.parse(init.body as string) : undefined });
    return reply(key);
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

async function captureLog(run: () => Promise<void>): Promise<string[]> {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    await run();
  } finally {
    console.error = original;
  }
  return lines;
}

const demo = () =>
  buildToolSet((server: McpServer, getClient) => {
    server.tool(
      "demo",
      "d",
      {
        store_id: z.string(),
        zip: z.string().optional(),
        upc: z.string().optional(),
        page: z.number().int().optional(),
        fresh: z.boolean().optional(),
        sort: z.enum(["a", "b"]).optional(),
        ids: z.array(z.string()).optional(),
      },
      async (args) => {
        getClient();
        return { content: [{ type: "text", text: JSON.stringify(args) }] };
      },
    );
  });

test("concurrent users on one shared set each call the API with their own key", async () => {
  const set = await platformToolSet("google");
  await withFetch(
    async (key) => {
      await new Promise((r) => setTimeout(r, Math.random() * 15));
      return Response.json({ data: { echo: key } });
    },
    async (calls) => {
      const keys = Array.from({ length: 60 }, (_, i) => `sk_user_${i}`);
      const results = await Promise.all(keys.map((k) => callTool(set, "search_google", { query: k }, ctx(k), {})));
      results.forEach((r, i) => assert.match(text(r), new RegExp(`"${keys[i]}"`)));
      for (const c of calls) assert.equal((c.body as { query: string }).query, c.key);
      assert.equal(calls.length, 60);
    },
  );
});

test("a shared handler run outside a request throws instead of using someone's key", async () => {
  const set = await demo();
  const handler = set.byName.get("demo")!.handler as (a: unknown, b: unknown) => Promise<unknown>;
  await assert.rejects(handler({ store_id: "1" }, {}), /No request context/);
});

test("hosts on the same set share one built copy, and each names its own app on a dead key", async () => {
  const perplexity = await hostToolSet(HOSTS.find((h) => h.id === "perplexity")!);
  const manus = await hostToolSet(HOSTS.find((h) => h.id === "manus")!);
  assert.equal(perplexity, manus);
  await withFetch(
    async () => Response.json({ error: "Invalid API key" }, { status: 401 }),
    async () => {
      for (const app of ["Perplexity", "Manus"]) {
        const r = await callTool(manus, "search_google", { query: "x" }, ctx("sk_dead", { notAuthorized: `Reconnect Scavio in ${app}` }), {});
        assert.equal(r.isError, true);
        assert.match(text(r), new RegExp(`Reconnect Scavio in ${app}`));
      }
    },
  );
});

test("the platform selection keeps its meaning: default, all and none", async () => {
  const names = async (s?: string) => (await platformToolSet(s)).tools.map((t) => t.name);
  assert.deepEqual(await names("none"), ["get_usage"]);
  assert.ok((await names()).includes("extract_url"));
  const all = await names("all");
  assert.equal(new Set(all).size, all.length);
  assert.ok(all.length > 2000);
});

test("empty optionals, numeric ids and numbers sent as text are accepted", async () => {
  const set = await demo();
  let out = "";
  const log = await captureLog(async () => {
    const r = await callTool(set, "demo", { store_id: 2119, zip: null, sort: "", page: "2", fresh: "true", ids: [1, 2] }, ctx("k"), {});
    assert.equal(r.isError, undefined);
    out = text(r);
  });
  assert.deepEqual(JSON.parse(out), { store_id: "2119", page: 2, fresh: true, ids: ["1", "2"] });
  assert.equal(JSON.parse(log[0]).event, "tool_args_repaired");
});

test("a value that could be wrong is refused, not guessed", () => {
  const str = (key: string) => [{ code: "invalid_type", expected: "string", path: [key] }];
  assert.equal(repairArgs({ upc: 12345678901 }, str("upc")), null); // may have lost a leading zero
  assert.equal(repairArgs({ zip: 7306 }, str("zip")), null);
  assert.deepEqual(repairArgs({ zip: 90210 }, str("zip")), { zip: "90210" });
  assert.equal(repairArgs({ id: 2 ** 60 }, str("id")), null); // JSON already rounded it
  assert.equal(repairArgs({ q: "" }, []), null);
});

test("rejected calls keep the SDK's message, and the log holds no values or made-up names", async () => {
  const set = await demo();
  const log = await captureLog(async () => {
    const r = await callTool(set, "demo", { store_id: null, sort: "secret-value", "secret-key": 1 }, ctx("sk_secret"), {});
    assert.equal(r.isError, true);
    assert.match(text(r), /^MCP error -32602: Input validation error: Invalid arguments for tool demo: /);
  });
  assert.equal(log.length, 1);
  assert.ok(!log[0].includes("secret"), log[0]);
  assert.deepEqual(JSON.parse(log[0]).fields.sort(), ["sort:invalid_value", "store_id:invalid_type"]);
  assert.match(text(await callTool(set, "nope", {}, ctx("k"), {})), /Tool nope not found/);
});
