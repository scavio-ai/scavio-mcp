import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const NAMES = ["search_ubereats_restaurants", "get_ubereats_menu"];

test("Uber Eats loads by its key only, read-only, with its price, timeout and inputs", async () => {
  const { tools } = await platformToolSet("ubereats");
  assert.deepEqual(tools.map((t) => t.name), [...NAMES, "get_usage"]);
  const others = [await platformToolSet(undefined), ...(await Promise.all(HOSTS.map((h) => hostToolSet(h))))];
  for (const set of others) for (const t of set.tools) assert.ok(!NAMES.includes(t.name), t.name);
  for (const t of tools.slice(0, 2)) {
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
    assert.match(t.description!, / 1 credit\. .* allow 100 s\.$/, t.name);
  }
  assert.deepEqual(tools.slice(0, 2).map((t) => t.title), ["Search Uber Eats Restaurants", "Get Uber Eats Menu"]);
  assert.deepEqual(tools.slice(0, 2).map((t) => Object.keys(t.inputSchema.properties ?? {})), [["city", "cuisine", "page"], ["url", "store_id"]]);
});

test("Uber Eats tools post to their endpoints, keep a price of 0 and leave out images", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  // Values from a real answer, shortened to one item.
  const item = {
    item_id: "a7626d8f-5cd1-5000-9624-45b1221ddb0f", name: "Green Sauce", price: 0, priced_by_options: false, sold_out: false, has_options: false,
    image: "https://tb-static.uber.com/prod/image-proc/processed_images/f80a499bb598ab5c3a45e6af0a7f6978/d03e52b3c8af19d8fa8222e23efd9cfa.jpeg",
  };
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(init.body as string)]);
    return Response.json({ data: { review_count: "7000+", menus: [{ name: "Lunch/Dinner", sections: [{ items: [item] }] }] }, credits_used: 1 });
  }) as typeof fetch;
  const url = "https://www.ubereats.com/store/taco-bell-7153-e-thomas-rd/GE3Aei6BSX-3sz4ryggrrg";
  try {
    const set = await platformToolSet("ubereats");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_ue", "test"), source: "test" }, {});
    await run(NAMES[0], { city: "Phoenix, AZ", page: 5 });
    await run(NAMES[0], { city: "phoenix-az", cuisine: "mexican" });
    await run(NAMES[1], { url });
    const r = await run(NAMES[1], { store_id: "GE3Aei6BSX-3sz4ryggrrg" });
    const { image, ...kept } = item;
    assert.deepEqual(JSON.parse((r.content as [{ text: string }])[0].text).data.menus[0].sections[0].items, [kept]);
    for (const args of [{}, { city: "Phoenix, AZ", page: 6 }]) assert.equal((await run(NAMES[0], args)).isError, true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/ubereats/stores", { city: "Phoenix, AZ", page: 5 }],
    ["/api/v1/ubereats/stores", { city: "phoenix-az", cuisine: "mexican" }],
    ["/api/v1/ubereats/store", { url }],
    ["/api/v1/ubereats/store", { store_id: "GE3Aei6BSX-3sz4ryggrrg" }],
  ]);
});

test("tool search finds the Uber Eats tools and keeps Yelp and Google Maps for restaurants in general", async () => {
  const { search } = await loadCatalog();
  const top = (q: string, n = 3) => search.search(q, n).hits.map((h) => h.name);
  assert.equal(top("uber eats restaurants in phoenix")[0], "search_ubereats_restaurants");
  assert.equal(top("ubereats menu of taco bell")[0], "get_ubereats_menu");
  assert.ok(top("doordash restaurants in phoenix", 2).every((n) => !n.includes("ubereats")));
  const general = top("best restaurants in chicago", 5);
  for (const n of ["search_yelp", "google_maps_search"]) assert.ok(general.includes(n), general.join(", "));
});
