import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const NAMES = ["get_talabat_areas", "search_talabat_restaurants", "get_talabat_menu"];

test("Talabat loads by its key only, read-only, with its price, timeout and inputs", async () => {
  const tools = (await platformToolSet("talabat")).tools;
  assert.deepEqual(tools.map((t) => t.name), [...NAMES, "get_usage"]);
  const others = [await platformToolSet(undefined), ...(await Promise.all(HOSTS.map((h) => hostToolSet(h))))];
  for (const set of others) for (const t of set.tools) assert.ok(!NAMES.includes(t.name), t.name);
  for (const t of tools.slice(0, 3)) {
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
    assert.match(t.description!, / 1 credit\. .* allow 100 s\.$/, t.name);
  }
  assert.deepEqual(tools.slice(0, 3).map((t) => t.title), ["Get Talabat Areas", "Search Talabat Restaurants", "Get Talabat Menu"]);
  assert.deepEqual(tools.slice(0, 3).map((t) => Object.keys(t.inputSchema.properties ?? {})), [
    ["city", "language"], ["area_id", "url", "cuisine", "page", "language"], ["url", "store_id", "language"],
  ]);
});

test("Talabat tools post to their endpoints; areas lose their link, menus their images, lists keep both", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  // Values from real answers, shortened to one row.
  const area = { area_id: 103657, name: "Muraqqabat", city: "Dubai" };
  const store = { store_id: "643028", delivery_fee: 0, url: "https://www.talabat.com/uae/restaurant/643028/oregano?aid=1207", image: "https://talabat.dhmedia.io/i" };
  const item = { item_id: "1001002624634", name: "Lunch Deal - Pasta", price: 49, priced_by_options: false, has_options: true };
  const data: Record<string, unknown> = {
    areas: { areas: [{ ...area, url: "https://www.talabat.com/uae/restaurants/103657/muraqqabat" }] },
    stores: { stores: [store] },
    store: { store_id: "643028", url: store.url, logo: store.image, image: store.image, sections: [{ name: "Combos", items: [{ ...item, image: store.image }] }] },
  };
  globalThis.fetch = (async (input: unknown, init: RequestInit) => {
    const { pathname } = new URL(String(input));
    calls.push([pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: data[pathname.split("/").pop()!], credits_used: 1 });
  }) as typeof fetch;
  try {
    const set = await platformToolSet("talabat");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_tb", "test"), source: "test" }, {});
    const answer = async (name: string, args: unknown) => JSON.parse(((await run(name, args)).content as [{ text: string }])[0].text).data;
    assert.deepEqual(await answer(NAMES[0], { city: "dubai" }), { areas: [area] });
    assert.deepEqual(await answer(NAMES[1], { area_id: 1207, cuisine: "pizza", page: 2, language: "ar" }), { stores: [store] });
    assert.deepEqual(await answer(NAMES[2], { store_id: "643028" }), { store_id: "643028", url: store.url, sections: [{ name: "Combos", items: [item] }] });
    for (const [name, args] of [[NAMES[0], { city: "doha" }], [NAMES[1], { area_id: 1207, page: 0 }], [NAMES[2], { store_id: "643028", language: "fr" }]] as const)
      assert.equal((await run(name, args)).isError, true, name);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/talabat/areas", { city: "dubai" }],
    ["/api/v1/talabat/stores", { area_id: 1207, cuisine: "pizza", page: 2, language: "ar" }],
    ["/api/v1/talabat/store", { store_id: "643028" }],
  ]);
});

test("food delivery finds the three delivery sites, and other requests keep their own tools", async () => {
  const { search } = await loadCatalog();
  const top = (q: string, n = 5) => search.search(q, n).hits.map((h) => h.name);
  const three = ["search_doordash_restaurants", "search_ubereats_restaurants", "search_talabat_restaurants"];
  assert.deepEqual(top("food delivery", 3), three);
  for (const q of ["pizza delivery", "takeaway near me"]) assert.deepEqual(top(q, 3), three, q);
  assert.equal(top("food delivery in dubai")[0], "search_talabat_restaurants");
  assert.ok(top("restaurants in dubai").includes("search_talabat_restaurants"));
  assert.equal(top("talabat areas in sharjah")[0], "get_talabat_areas");
  assert.equal(top("talabat menu of oregano")[0], "get_talabat_menu");

  const chicago = top("best restaurants in chicago");
  for (const n of ["search_yelp", "google_maps_search", "search_google"]) assert.ok(chicago.includes(n), chicago.join(", "));
  const delivery = /doordash|ubereats|talabat/;
  assert.ok(chicago.every((n) => !n.includes("talabat")), chicago.join(", "));
  for (const q of ["grocery delivery", "grocery delivery slots", "instacart delivery", "whole foods delivery", "free delivery shoes", "delivery time for a product", "dog food price", "organic food", "plumbers in austin", "hotels in dubai"])
    assert.ok(top(q).every((n) => !delivery.test(n)), `${q}: ${top(q).join(", ")}`);
});
