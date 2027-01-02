import assert from "node:assert/strict";
import test from "node:test";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const NAMES = ["search_doordash_restaurants", "get_doordash_menu"];
const names = async (s?: string) => (await platformToolSet(s)).tools.map((t) => t.name);

test("DoorDash loads by its key only: not by default, not in an app's reviewed set", async () => {
  assert.deepEqual(await names("doordash"), [...NAMES, "get_usage"]);
  const others = [await names(), ...(await Promise.all(HOSTS.map(async (h) => (await hostToolSet(h)).tools.map((t) => t.name))))];
  for (const set of others) for (const n of NAMES) assert.ok(!set.includes(n), n);
});

test("DoorDash tools are read-only, state their credits and timeout, and offer only the API's inputs", async () => {
  const { tools } = await platformToolSet("doordash");
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  for (const n of NAMES) {
    assert.equal(tool(n).annotations?.readOnlyHint, true, n);
    assert.match(tool(n).description!, / 2 credits\. .* allow 100 s\.$/, n);
  }
  assert.equal(tool("search_doordash_restaurants").title, "Search DoorDash Restaurants");
  assert.equal(tool("get_doordash_menu").title, "Get DoorDash Menu");
  const inputs = (name: string) => Object.keys(tool(name).inputSchema.properties ?? {});
  assert.deepEqual(inputs("search_doordash_restaurants"), ["city", "cuisine"]);
  assert.deepEqual(tool("search_doordash_restaurants").inputSchema.required, ["city"]);
  assert.deepEqual(inputs("get_doordash_menu"), ["url", "store_id"]);
});

test("DoorDash tools post to their endpoints, send only what was given and keep price_from false", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  // Values from a real answer, shortened to one item.
  const item = { item_id: "859836331", name: "Dozen Donut Holes", price: 4.99, price_from: false, regular_price: null, offer: null };
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: { store_id: "2160069", item_count: 78, sections: [{ name: "Most Ordered", item_count: 12, items: [item] }] }, credits_used: 2 });
  }) as typeof fetch;
  const url = "https://www.doordash.com/store/rainbow-donuts-phoenix-2160069/";
  try {
    const set = await platformToolSet("doordash");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_dd", "test"), source: "test" }, {});
    await run("search_doordash_restaurants", { city: "Phoenix, AZ" });
    await run("search_doordash_restaurants", { city: "phoenix-az", cuisine: "mexican" });
    await run("get_doordash_menu", { url });
    const r = await run("get_doordash_menu", { store_id: "2160069" });
    const [{ text }] = r.content as [{ text: string }];
    assert.deepEqual(JSON.parse(text).data.sections[0].items[0], { item_id: "859836331", name: "Dozen Donut Holes", price: 4.99, price_from: false });
    for (const args of [{}, { city: "" }, { city: "Phoenix, AZ", cuisine: "x".repeat(61) }]) assert.equal((await run("search_doordash_restaurants", args)).isError, true);
    assert.equal((await run("get_doordash_menu", { store_id: "1".repeat(16) })).isError, true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/doordash/stores", { city: "Phoenix, AZ" }],
    ["/api/v1/doordash/stores", { city: "phoenix-az", cuisine: "mexican" }],
    ["/api/v1/doordash/store", { url }],
    ["/api/v1/doordash/store", { store_id: "2160069" }],
  ]);
});

test("tool search finds the DoorDash tools", async () => {
  const { search } = await loadCatalog();
  const top = (q: string) => search.search(q, 3).hits.map((h) => h.name);
  assert.equal(top("doordash restaurants in phoenix")[0], "search_doordash_restaurants");
  assert.equal(top("door dash thai restaurants")[0], "search_doordash_restaurants");
  assert.equal(top("doordash menu of rainbow donuts")[0], "get_doordash_menu");
  assert.ok(top("doordash menu prices for a restaurant").includes("get_doordash_menu"));
  assert.ok(top("restaurant menu with prices").includes("get_doordash_menu"));
  // Another site named with restaurants still wins.
  assert.equal(top("yelp best restaurants chicago")[0], "search_yelp");
});
