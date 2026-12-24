import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const NAMES = ["search_temu", "get_temu_product"];

test("Temu loads by its key only: not by default, not in an app's reviewed set", async () => {
  const names = async (s?: string) => (await platformToolSet(s)).tools.map((t) => t.name);
  assert.deepEqual(await names("temu"), [...NAMES, "get_usage"]);
  const others = [await names(), ...(await Promise.all(HOSTS.map(async (h) => (await hostToolSet(h)).tools.map((t) => t.name))))];
  for (const set of others) for (const n of NAMES) assert.ok(!set.includes(n), n);
});

test("Temu tools post to their endpoints and send only what was given", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({
      data: { product_id: "601099519151014", price: 2.85, sold_text: "200K+ sold", variants: [{ sku_id: "17592248356700", price: 5.44, stock: 335 }] },
      credits_used: 8,
    });
  }) as typeof fetch;
  try {
    const set = await platformToolSet("temu");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_temu", "test"), source: "test" }, {});
    await run("search_temu", { query: "yoga mat", sort_by: "price_asc" });
    await run("search_temu", { query: "yoga mat" });
    const r = await run("get_temu_product", { product_id: "601099519151014" });
    for (const kept of ["200K+ sold", "17592248356700", "5.44", "335"]) assert.ok(JSON.stringify(r.content).includes(kept), kept);
    assert.equal((await run("search_temu", { query: "yoga mat", sort_by: "cheapest" })).isError, true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/temu/search", { query: "yoga mat", sort_by: "price_asc" }],
    ["/api/v1/temu/search", { query: "yoga mat" }],
    ["/api/v1/temu/product", { product_id: "601099519151014" }],
  ]);
});

test("tool search finds the Temu tools", async () => {
  const { search } = await loadCatalog();
  const top = (q: string) => search.search(q, 3).hits.map((h) => h.name);
  assert.ok(top("search temu for yoga mats").includes("search_temu"));
  assert.ok(top("temu product price and variants").includes("get_temu_product"));
});
