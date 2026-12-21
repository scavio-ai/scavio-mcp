import { test } from "node:test";
import assert from "node:assert/strict";
import { buildToolSet } from "../src/lib/tool-registry.js";
import { registerOlxTools } from "../src/tools/olx.js";

type Prop = { enum?: string[] };
const props = async (name: string) => {
  const set = await buildToolSet(registerOlxTools);
  const tool = set.tools.find((t) => t.name === name);
  assert.ok(tool, name);
  return tool.inputSchema.properties as Record<string, Prop>;
};

test("OLX Brasil is on search and offer only", async () => {
  for (const name of ["search_olx", "get_olx_offer"]) {
    assert.ok((await props(name)).country.enum?.includes("br"), name);
  }
  for (const name of ["get_olx_seller", "get_olx_seller_ads", "get_olx_filters", "get_olx_categories", "search_olx_locations", "get_olx_suggestions", "get_olx_similar"]) {
    assert.ok(!(await props(name)).country.enum?.includes("br"), name);
  }
});

test("search_olx takes a Brazilian state, other tools do not", async () => {
  const state = (await props("search_olx")).state;
  assert.equal(state.enum?.length, 27);
  assert.ok(state.enum?.includes("sp") && state.enum?.includes("df") && state.enum?.includes("rs"));
  assert.equal((await props("get_olx_offer")).state, undefined);
  assert.equal((await props("get_olx_seller_ads")).state, undefined);
});
