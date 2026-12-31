import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";
import { US_STORES } from "../src/tools/us-stores.js";

const KEYS = Object.keys(US_STORES);
const EXTRAS: Record<string, string[]> = {
  bootbarn: ["get_bootbarn_clearance", "get_bootbarn_stores", "get_bootbarn_store_stock"],
  sportsmans: ["get_sportsmans_clearance", "get_sportsmans_stores"],
};
const namesOf = (key: string) => [`search_${key}`, `get_${key}_category`, `get_${key}_product`, ...(EXTRAS[key] ?? [])];
const names = async (s?: string) => (await platformToolSet(s)).tools.map((t) => t.name);

test("each US store loads by its key only: not by default, not in an app's reviewed set", async () => {
  assert.equal(KEYS.length, 10);
  for (const key of KEYS) assert.deepEqual(await names(key), [...namesOf(key), "get_usage"]);
  const others = [await names(), ...(await Promise.all(HOSTS.map(async (h) => (await hostToolSet(h)).tools.map((t) => t.name))))];
  for (const set of others) for (const n of KEYS.flatMap(namesOf)) assert.ok(!set.includes(n), n);
});

test("US store tools are read-only, state their credits and offer only the inputs the store has", async () => {
  const { tools } = await platformToolSet(KEYS.join(","));
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const inputs = (name: string) => Object.keys(tool(name).inputSchema.properties ?? {});
  for (const n of KEYS.flatMap(namesOf)) {
    assert.equal(tool(n).annotations?.readOnlyHint, true, n);
    assert.ok(tool(n).title, n);
  }
  const two = ["bose", "ralphlauren", "columbia", "bootbarn"].flatMap(namesOf).concat("get_neimanmarcus_product");
  for (const n of KEYS.flatMap(namesOf)) assert.match(tool(n).description!, two.includes(n) ? / 2 credits\. / : / 1 credit\. /, n);
  assert.deepEqual(inputs("search_worldmarket"), ["query", "sort_by", "page"]);
  assert.deepEqual(inputs("search_landsend"), ["query"]);
  assert.deepEqual(inputs("get_landsend_category"), ["category", "sort_by", "page"]);
  assert.deepEqual(inputs("search_columbia"), ["query", "sort_by"]);
  assert.deepEqual(inputs("get_columbia_category"), ["category", "sort_by"]);
  assert.equal(tool("get_landsend_product").title, "Get Lands' End Product");
  assert.deepEqual(inputs("get_bootbarn_clearance"), ["sort_by", "page"]);
  assert.deepEqual(inputs("get_bootbarn_stores"), ["zip", "radius_miles"]);
  assert.deepEqual(inputs("get_bootbarn_store_stock"), ["sku", "zip", "store_id"]);
  assert.equal(tool("get_bootbarn_store_stock").title, "Get Boot Barn Store Stock");
  assert.deepEqual(inputs("get_sportsmans_clearance"), ["department", "sort_by", "page"]);
  assert.deepEqual(tool("get_sportsmans_clearance").inputSchema.required, ["department"]);
  assert.deepEqual(inputs("get_sportsmans_stores"), ["state", "url"]);
  assert.match(tool("get_sportsmans_product").description!, /no store stock/);
  assert.equal(tool("get_sportsmans_stores").title, "Get Sportsman's Warehouse Stores");
});

test("US store tools post to their endpoints and send only what was given", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: { product_id: "prod288030125", price: 169.99, regular_price: 425, promo_price: 101.99 }, credits_used: 2 });
  }) as typeof fetch;
  const expected: [string, unknown][] = [];
  try {
    const set = await platformToolSet(KEYS.join(","));
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_us", "test"), source: "test" }, {});
    for (const [key, store] of Object.entries(US_STORES)) {
      await run(`search_${key}`, { query: "gift" });
      await run(`get_${key}_category`, { category: store.category.example, sort_by: store.category.sorts[0] });
      const r = await run(`get_${key}_product`, { product_id: store.product.id });
      for (const kept of ["169.99", "425", "101.99"]) assert.ok(JSON.stringify(r.content).includes(kept), kept);
      expected.push(
        [`/api/v1/${key}/search`, { query: "gift" }],
        [`/api/v1/${key}/category`, { category: store.category.example, sort_by: store.category.sorts[0] }],
        [`/api/v1/${key}/product`, { product_id: store.product.id }],
      );
    }
    assert.equal((await run("search_bose", { query: "speaker", sort_by: "price_asc" })).isError, true);
    assert.equal((await run("get_bose_category", { category: "c/headphones", page: 51 })).isError, true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, expected);
});

test("Boot Barn clearance, stores and store stock post to their endpoints and keep in_stock false", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: { store: "Boot Barn", sku: "36459600037", in_stock: false, count: 0, stores: [] }, credits_used: 2 });
  }) as typeof fetch;
  try {
    const set = await platformToolSet("bootbarn");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_us", "test"), source: "test" }, {});
    await run("get_bootbarn_clearance", { sort_by: "customer_favorites", page: 250 });
    await run("get_bootbarn_stores", { zip: "84045", radius_miles: 500 });
    await run("get_bootbarn_store_stock", { sku: "36459600037", zip: "84045" });
    const r = await run("get_bootbarn_store_stock", { sku: "36459600037", store_id: "0287" });
    assert.match(JSON.stringify(r.content), /in_stock[\\"]*:\s*false/);
    for (const [name, args] of [
      ["search_bootbarn", { query: "ariat boots", sort_by: "featured" }],
      ["get_bootbarn_clearance", { page: 251 }],
      ["get_bootbarn_stores", { zip: "8404" }],
      ["get_bootbarn_stores", { zip: "84045", radius_miles: 501 }],
    ] as const) assert.equal((await run(name, args)).isError, true, name);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/bootbarn/clearance", { sort_by: "customer_favorites", page: 250 }],
    ["/api/v1/bootbarn/stores", { zip: "84045", radius_miles: 500 }],
    ["/api/v1/bootbarn/store-stock", { sku: "36459600037", zip: "84045" }],
    ["/api/v1/bootbarn/store-stock", { sku: "36459600037", store_id: "0287" }],
  ]);
});

test("Sportsman's Warehouse clearance and stores post to their endpoints", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: { store: "Sportsman's Warehouse", count: 0 }, credits_used: 1 });
  }) as typeof fetch;
  const url = "https://stores.sportsmans.com/sportsmans-warehouse/us/ut/saratoga-springs/851-n.-redwood-rd";
  try {
    const set = await platformToolSet("sportsmans");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_us", "test"), source: "test" }, {});
    await run("get_sportsmans_clearance", { department: "footwear", sort_by: "sale", page: 200 });
    await run("get_sportsmans_stores", { state: "UT" });
    await run("get_sportsmans_stores", { url });
    for (const [name, args] of [
      ["get_sportsmans_clearance", {}],
      ["get_sportsmans_clearance", { department: "tents" }],
      ["get_sportsmans_clearance", { department: "camping", page: 201 }],
      ["get_sportsmans_stores", { state: "Utah" }],
    ] as const) assert.equal((await run(name, args)).isError, true, name);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/sportsmans/clearance", { department: "footwear", sort_by: "sale", page: 200 }],
    ["/api/v1/sportsmans/stores", { state: "UT" }],
    ["/api/v1/sportsmans/stores", { url }],
  ]);
});

test("tool search finds the US store tools", async () => {
  const { search } = await loadCatalog();
  const top = (q: string) => search.search(q, 3).hits.map((h) => h.name);
  assert.ok(top("search world market for coffee mugs").includes("search_worldmarket"));
  assert.ok(top("neiman marcus product price and sizes").includes("get_neimanmarcus_product"));
  assert.ok(top("lands' end category new arrivals").includes("get_landsend_category"));
  assert.ok(top("search columbia sportswear jackets").includes("search_columbia"));
  assert.ok(top("search ralph lauren polo shirts").includes("search_ralphlauren"));
  assert.equal(top("search boot barn for ariat boots")[0], "search_bootbarn");
  assert.equal(top("boot barn clearance")[0], "get_bootbarn_clearance");
  assert.ok(top("which boot barn stores have this size in stock").includes("get_bootbarn_store_stock"));
  assert.ok(top("boots uk product price").every((n) => !n.includes("bootbarn")));
  assert.equal(top("search sportsman's warehouse for tents")[0], "search_sportsmans");
  assert.equal(top("sportsmans warehouse clearance fishing")[0], "get_sportsmans_clearance");
  assert.ok(top("sportsman's warehouse stores in utah").includes("get_sportsmans_stores"));
  // A brand other stores sell: the store named with it wins.
  assert.equal(top("bose headphones best buy search")[0], "search_bestbuy");
});
