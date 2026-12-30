import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOSTS } from "../src/hosts/index.js";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { hostToolSet, platformToolSet } from "../src/tools/shared.js";

const NAME = "get_home_depot_availability";

test("availability at /chatgpt and /claude stays byte for byte as published", async () => {
  const published = readFileSync(new URL("./fixtures/homedepot-chatgpt.json", import.meta.url), "utf8").trim();
  for (const id of ["chatgpt", "claude"]) {
    const { tools } = await hostToolSet(HOSTS.find((h) => h.id === id)!);
    assert.equal(JSON.stringify(tools.filter((t) => t.name === NAME)), published, id);
  }
});

test("several items and stores reach the API as sent, and one item still works", async () => {
  const original = globalThis.fetch;
  const calls: [string, unknown][] = [];
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push([new URL(String(url)).pathname, JSON.parse(String(init.body))]);
    return Response.json({ data: {} });
  }) as typeof fetch;
  const bulk = { item_ids: ["202088775", "100087613"], store_ids: ["0121", "4702"] };
  const single = { item_id: "202088775", store_id: "0121" };
  try {
    const set = await platformToolSet("homedepot");
    const run = (args: unknown) => callTool(set, NAME, args, { client: new ScavioClient("sk_hd"), source: "test" }, {});
    await run(bulk);
    await run(single);
    const over = await run({ item_ids: Array.from({ length: 16 }, (_, i) => String(i + 1)), store_id: "0121" }).catch(() => ({ isError: true }));
    assert.equal((over as { isError?: boolean }).isError, true);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(calls, [["/api/v1/homedepot/availability", bulk], ["/api/v1/homedepot/availability", single]]);
});
