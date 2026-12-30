import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ScavioClient } from "../src/lib/client.js";
import { callTool, type RequestContext } from "../src/lib/tool-registry.js";
import { JOB_TOOLS, loadCatalog, SEARCH_MODE_INSTRUCTIONS, searchModeToolSet, searchScope, usesSearchMode } from "../src/tools/catalog.js";
import { platformToolSet } from "../src/tools/shared.js";

const ctx = (platforms?: ReadonlySet<string>): RequestContext => ({ client: new ScavioClient("sk_search", "scavio-mcp-search"), source: "scavio-mcp-search", platforms });
const text = (r: { content: unknown }) => (r.content as { text: string }[])[0].text;
const run = async (name: string, args: unknown, c = ctx()) => callTool(await searchModeToolSet(), name, args, c, {});

async function withFetch(body: unknown, work: (urls: string[]) => Promise<void>) {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    urls.push(String(url));
    return Response.json(body);
  }) as typeof fetch;
  try {
    await work(urls);
  } finally {
    globalThis.fetch = original;
  }
}

// Requests modelled on the endpoints customers called in the week to 2026-12-18;
// `query` was written by a model that saw only the request and search_tools' description.
test("the right tool is in the top 5 for at least 95% of realistic searches", async () => {
  const cases = JSON.parse(readFileSync(new URL("./fixtures/tool-search.json", import.meta.url), "utf8")) as { query: string; tools: string[] }[];
  const { search, byName } = await loadCatalog();
  for (const c of cases) for (const t of c.tools) assert.ok(byName.has(t), `${t} does not exist`);
  const missed = cases.filter((c) => !search.search(c.query, 5).hits.some((h) => c.tools.includes(h.name)));
  const rate = 1 - missed.length / cases.length;
  assert.ok(cases.length >= 100);
  assert.ok(rate >= 0.95, `${(rate * 100).toFixed(1)}%, missed: ${missed.map((m) => m.query).join(" | ")}`);
});

test("every platform is found by its own name", async () => {
  const { search, byName } = await loadCatalog();
  const platforms = new Set([...byName.values()].map((e) => e.platform).filter((p) => p !== "account")); // get_usage, not a site
  const lost = [...platforms].filter((p) => !search.search(`${p} search`, 5).hits.some((h) => byName.get(h.name)!.platform === p));
  assert.deepEqual(lost, []);
});

test("search mode lists five tools and stays small", async () => {
  const { tools } = await searchModeToolSet();
  assert.deepEqual(tools.map((t) => t.name), ["search_tools", "list_tools", "get_tool_details", "call_tool", "call_job_tool"]);
  assert.ok(JSON.stringify(tools).length < 7_000, `${JSON.stringify(tools).length} bytes`);
  for (const t of tools) assert.ok(t.title && t.annotations, t.name);
  assert.deepEqual(tools.filter((t) => !t.annotations!.readOnlyHint).map((t) => t.name), ["call_job_tool"]);
  // Some clients cut descriptions and instructions at 1024 characters.
  for (const text of [SEARCH_MODE_INSTRUCTIONS, ...tools.map((t) => t.description!)]) assert.ok(text.length <= 1024, `${text.length}`);
});

test("every tool that is not read-only is refused by call_tool", async () => {
  const { byName } = await loadCatalog();
  const writes = [...byName.values()].filter((e) => !e.readOnly).map((e) => e.name);
  assert.equal(writes.length, 6);
  await withFetch({}, async (urls) => {
    for (const name of writes) assert.equal((await run("call_tool", { name, arguments: {} })).isError, true, name);
    assert.deepEqual(urls, []);
  });
});

test("call_tool runs a tool, accepts arguments sent as text, and explains wrong inputs", async () => {
  await withFetch({ data: { ok: 1 } }, async (urls) => {
    assert.match(text(await run("call_tool", { name: "search_costco", arguments: { query: "tv" } })), /ok/);
    assert.match(text(await run("call_tool", { name: "search_costco", arguments: '{"query":"tv"}' })), /ok/);
    assert.equal(urls.length, 2);
    const wrong = await run("call_tool", { name: "search_costco", arguments: { q: "tv" } });
    assert.equal(wrong.isError, true);
    assert.match(text(wrong), /Input schema of search_costco: \{.*"query"/s);
    assert.match(text(await run("call_tool", { name: "costco_search" })), /Closest: .*search_costco/);
    assert.equal(urls.length, 2);
  });
});

test("a tool called by its own name still runs although it is not listed", async () => {
  await withFetch({ data: { ok: 1 } }, async () => {
    assert.match(text(await run("search_zillow", { location: "Austin, TX" })), /ok|Input validation/);
    assert.match(text(await run("search_costco", { query: "tv" })), /ok/);
    assert.match(text(await run("not_a_tool", {})), /not found/);
  });
  // The normal endpoint keeps refusing what the connection did not load.
  assert.match(text(await callTool(await platformToolSet("google"), "search_costco", { query: "tv" }, ctx(), {})), /not found/);
});

test("platforms= limits what search mode finds and runs", async () => {
  const scope = searchScope("costco,kroger");
  const found = JSON.parse(text(await run("search_tools", { query: "grocery search", limit: 20 }, ctx(scope))));
  assert.deepEqual([...new Set(found.tools.map((t: { platform: string }) => t.platform))].sort(), ["costco", "kroger"]);
  assert.equal((await run("call_tool", { name: "search_walmart", arguments: { query: "x" } }, ctx(scope))).isError, true);
  assert.equal(searchScope(" "), undefined);
});

test("the Kroger banners find the Kroger tools", async () => {
  for (const name of ["Smith's", "Ralphs", "Ralph's", "King Soopers", "kingsoopers", "king-soopers", "king_soopers"]) {
    assert.equal(JSON.parse(text(await run("search_tools", { query: `${name} milk price` }))).tools[0].platform, "kroger", name);
    assert.match(text(await run("list_tools", { site: name })), /^kroger: /, name);
  }
});

test("details return the schema of each tool asked for", async () => {
  const d = JSON.parse(text(await run("get_tool_details", { names: ["search_costco", "nope"] })));
  assert.equal(d.tools[0].input_schema.type, "object");
  assert.deepEqual(d.not_found, ["nope"]);
});

test("list_tools names every tool of a site, or all of them, and every name can be called", async () => {
  const { byName } = await loadCatalog();
  const one = text(await run("list_tools", { site: "YouTube" }));
  assert.match(one, /^youtube: .*\bget_youtube_streams\b/);
  assert.ok(one.length < 1500, `${one.length}`);
  assert.deepEqual(text(await run("list_tools", { site: "twitter and Home Depot" })).split("\n").map((l) => l.split(":")[0]).sort(), ["homedepot", "x"]);

  const all = text(await run("list_tools", {}));
  const names = all.split("\n").flatMap((l) => l.slice(l.indexOf(": ") + 2).split(" "));
  assert.equal(names.length, byName.size - 3);
  for (const n of names) assert.ok(byName.has(n), n);
  assert.ok(all.length < 70_000, `${all.length}`);

  const unknown = await run("list_tools", { site: "craigslist" });
  assert.equal(unknown.isError, true);
  assert.match(text(unknown), /Sites: extract, /);
  assert.equal(text(await run("list_tools", {}, ctx(searchScope("costco")))).split("\n").length, 2);
});

test("search mode is the default, and naming platforms still lists their tools", () => {
  assert.equal(usesSearchMode(undefined, undefined), true);
  assert.equal(usesSearchMode("", " "), true);
  assert.equal(usesSearchMode(undefined, "default"), false);
  assert.equal(usesSearchMode(undefined, "costco"), false);
  assert.equal(usesSearchMode("search", "costco"), true);
});

test("search results spell out short lists of allowed values", async () => {
  const found = JSON.parse(text(await run("search_tools", { query: "walmart product search" })));
  const tool = found.tools.find((t: { name: string }) => t.name === "search_walmart");
  assert.match(tool.inputs, /^query\*, .*sort_by\(best_match\|price_low\|price_high/);
});

test("call_job_tool runs exactly the job tools, and call_tool runs everything else including get_usage", async () => {
  const { byName } = await loadCatalog();
  for (const n of JOB_TOOLS) assert.equal(byName.get(n)!.readOnly, false, n);
  await withFetch({ data: { ok: 1 } }, async (urls) => {
    assert.match(text(await run("call_tool", { name: "crawl_website", arguments: { url: "https://example.com" } })), /run it with call_job_tool/);
    assert.equal((await run("call_job_tool", { name: "search_google", arguments: { query: "x" } })).isError, true);
    assert.equal(urls.length, 0);
    assert.match(text(await run("call_job_tool", { name: "cancel_api_batch", arguments: { id: "bat_1" } })), /ok/);
    assert.match(text(await run("call_job_tool", { name: "cancel_api_batch", arguments: {} })), /Input schema of cancel_api_batch/);
    assert.match(text(await run("call_tool", { name: "search_google", arguments: { query: "x" } })), /ok/);
    assert.equal((await run("call_tool", { name: "get_usage" }, ctx(searchScope("costco")))).isError, undefined);
    assert.equal(urls.length, 3);
  });
  const usage = JSON.parse(text(await run("search_tools", { query: "credit balance usage" })));
  assert.ok(usage.tools.some((t: { name: string }) => t.name === "get_usage"));
});

test("words that are also built-in object properties can be searched", async () => {
  const { search } = await loadCatalog();
  for (const w of ["constructor", "constructors", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    assert.ok(search.search(`${w} jobs on linkedin`, 5).hits.some((h) => h.platform === "linkedin"), w);
  }
});
