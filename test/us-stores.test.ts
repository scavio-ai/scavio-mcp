import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { loadCatalog } from "../src/tools/catalog.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";
import { US_STORES } from "../src/tools/us-stores.js";

const KEYS = Object.keys(US_STORES);
const namesOf = (key: string) => [`search_${key}`, `get_${key}_category`, `get_${key}_product`];
const names = async (s?: string) => (await platformToolSet(s)).tools.map((t) => t.name);

test("each US store loads by its key only: not by default, not in an app's reviewed set", async () => {
  assert.equal(KEYS.length, 8);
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
  const two = ["bose", "ralphlauren", "columbia"].flatMap(namesOf).concat("get_neimanmarcus_product");
  for (const n of KEYS.flatMap(namesOf)) assert.match(tool(n).description!, two.includes(n) ? / 2 credits\. / : / 1 credit\. /, n);
  assert.deepEqual(inputs("search_worldmarket"), ["query", "sort_by", "page"]);
  assert.deepEqual(inputs("search_landsend"), ["query"]);
  assert.deepEqual(inputs("get_landsend_category"), ["category", "sort_by", "page"]);
  assert.deepEqual(inputs("search_columbia"), ["query", "sort_by"]);
  assert.deepEqual(inputs("get_columbia_category"), ["category", "sort_by"]);
  assert.equal(tool("get_landsend_product").title, "Get Lands' End Product");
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

test("tool search finds the US store tools", async () => {
  const { search } = await loadCatalog();
  const top = (q: string) => search.search(q, 3).hits.map((h) => h.name);
  assert.ok(top("search world market for coffee mugs").includes("search_worldmarket"));
  assert.ok(top("neiman marcus product price and sizes").includes("get_neimanmarcus_product"));
  assert.ok(top("lands' end category new arrivals").includes("get_landsend_category"));
  assert.ok(top("search columbia sportswear jackets").includes("search_columbia"));
  assert.ok(top("search ralph lauren polo shirts").includes("search_ralphlauren"));
  // A brand other stores sell: the store named with it wins.
  assert.equal(top("bose headphones best buy search")[0], "search_bestbuy");
});
