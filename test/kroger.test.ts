import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const COUPON_BANNERS = ["kroger", "qfc", "fred_meyer", "jaycfoods", "ralphs"];
const BANNERS = ["kroger", "qfc", "fred_meyer", "jaycfoods", "smiths", "ralphs", "king_soopers"];
type Tool = { name: string; description?: string; inputSchema: { properties?: Record<string, unknown> } };
const banners = (t: Tool) => (t.inputSchema.properties!.banner as { enum: string[] }).enum;

test("every Kroger tool offers all seven banners, coupons five, and states its credits", async () => {
  const tools = ((await platformToolSet("kroger")).tools as Tool[]).filter((t) => t.name.includes("kroger"));
  const costs: Record<string, string> = {
    search_kroger: " 2 credits.", get_kroger_product: " 2 credits.", get_kroger_prices: " 3 credits (Smith's and King Soopers: 4).",
    find_kroger_stores: " 1 credit (Smith's and King Soopers: 2).", get_kroger_category: " 1 credit (Smith's and King Soopers: 2).",
    get_kroger_deals: " 1 credit (Smith's and King Soopers: 4).", get_kroger_suggestions: " 1 credit (Smith's and King Soopers: 4).", get_kroger_coupons: " 1 credit.",
  };
  assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(costs).sort());
  for (const t of tools) {
    const coupons = t.name === "get_kroger_coupons";
    assert.deepEqual(banners(t), coupons ? COUPON_BANNERS : BANNERS, t.name);
    assert.ok(t.description!.endsWith(costs[t.name]), t.name);
    assert.ok(t.description!.includes(coupons ? "Smith's and King Soopers coupons are not available" : "Jay C Food Stores, Smith's, Ralphs or King Soopers"), t.name);
  }
});

test("the Kroger tools at /chatgpt and /claude stay byte for byte as published", async () => {
  const published = JSON.parse(readFileSync(new URL("./fixtures/kroger-chatgpt.json", import.meta.url), "utf8"));
  for (const id of ["chatgpt", "claude"]) {
    const { tools } = await hostToolSet(HOSTS.find((h) => h.id === id)!);
    const kroger = tools.filter((t) => t.name.includes("kroger"));
    assert.equal(JSON.stringify(kroger), JSON.stringify(published), id);
    assert.ok(!/smith|ralphs|soopers/i.test(JSON.stringify(kroger)), id);
  }
});

test("the banner is sent to the API, and refused for coupons where there are none before any call", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(String(init.body))]);
    return Response.json({ data: {} });
  }) as typeof fetch;
  try {
    const set = await platformToolSet("kroger");
    const run = (name: string, args: unknown) => callTool(set, name, args, { client: new ScavioClient("sk_kroger"), source: "test" }, {});
    for (const banner of ["smiths", "ralphs", "king_soopers"]) await run("search_kroger", { query: "milk", banner });
    for (const banner of ["smiths", "king_soopers"]) {
      const refused = await run("get_kroger_coupons", { zip: "84101", banner }).catch(() => ({ isError: true }));
      assert.equal((refused as { isError?: boolean }).isError, true, banner);
    }
    await run("get_kroger_coupons", { zip: "90012", banner: "ralphs" });
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [
    ["/api/v1/kroger/search", { query: "milk", banner: "smiths" }],
    ["/api/v1/kroger/search", { query: "milk", banner: "ralphs" }],
    ["/api/v1/kroger/search", { query: "milk", banner: "king_soopers" }],
    ["/api/v1/kroger/coupons", { zip: "90012", banner: "ralphs" }],
  ]);
});
