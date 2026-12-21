import { test } from "node:test";
import assert from "node:assert/strict";
import { buildToolSet } from "../src/lib/tool-registry.js";
import { registerAlibabaTools } from "../src/tools/alibaba.js";

type Prop = { enum?: string[]; minLength?: number; maximum?: number };
const tools = async () => (await buildToolSet(registerAlibabaTools)).tools;
const props = async (name: string) => {
  const tool = (await tools()).find((t) => t.name === name);
  assert.ok(tool, name);
  return { properties: tool.inputSchema.properties as Record<string, Prop>, required: (tool.inputSchema.required ?? []) as string[] };
};

test("alibaba registers the buying request, shipping and related tools", async () => {
  const names = (await tools()).map((t) => t.name);
  for (const name of ["search_alibaba_buying_requests", "get_alibaba_buying_request", "get_alibaba_shipping", "get_alibaba_related_products"]) {
    assert.ok(names.includes(name), name);
  }
  assert.equal(names.length, 11);
});

test("buying request search needs no query and takes the site's filters", async () => {
  const { properties, required } = await props("search_alibaba_buying_requests");
  assert.deepEqual(required, []);
  assert.deepEqual(properties.posted_within.enum, ["1h", "3h", "12h", "24h", "3d", "7d"]);
  assert.deepEqual(properties.sort.enum, ["relevance", "newest"]);
  assert.equal(properties.page.maximum, 100);
});

test("detail, shipping and related take an id or a link, neither required", async () => {
  const request = await props("get_alibaba_buying_request");
  assert.deepEqual(request.required, []);
  assert.equal(request.properties.buying_request_id.minLength, 40);
  assert.ok(request.properties.url);
  for (const name of ["get_alibaba_shipping", "get_alibaba_related_products"]) {
    const { properties, required } = await props(name);
    assert.deepEqual(required, [], name);
    assert.ok(properties.product_id && properties.url, name);
  }
});
