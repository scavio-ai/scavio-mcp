import { test } from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { HOSTS, validateHosts, type HostProfile } from "../src/hosts/index.js";
import { chatgptPlugin, reviewedBroad, reviewedMinimal } from "../src/hosts/toolsets.js";
import { hostToolSet } from "../src/tools/shared.js";
import { ScavioClient } from "../src/lib/client.js";
import { MOVED } from "../src/lib/previous-tools.js";
import { CLAUDE_NOT_AUTHORIZED, MINIMAL_TOOLS, SEARCH_TOOLS } from "../src/tools/claude-directory.js";
import { CHATGPT_ADDED, CHATGPT_NOT_AUTHORIZED, CHATGPT_OWN_TEXT, CHATGPT_REMOVED, DESCRIPTIONS, notAuthorizedFor } from "../src/tools/chatgpt-app.js";
import { SHOPPING_TOOLS } from "../src/tools/shopping-directory.js";

async function toolNames(host: HostProfile): Promise<string[]> {
  const server = new McpServer({ name: "test", version: "0" });
  const client = new ScavioClient("sk_test_hosts", host.clientSource);
  host.register(server, () => client);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(b);
  const { tools } = await mcp.listTools();
  await mcp.close();
  return tools.map((t) => t.name).sort();
}

test("the two live listings keep their paths and client sources", () => {
  const byId = Object.fromEntries(HOSTS.map((h) => [h.id, h.clientSource]));
  assert.equal(byId.chatgpt, "scavio-mcp-chatgpt");
  assert.equal(byId.claude, "scavio-mcp-claude");
});

test("reconnect wording is unchanged for the live listings", () => {
  assert.equal(CHATGPT_NOT_AUTHORIZED, "The Scavio connection is no longer authorized. Reconnect Scavio in ChatGPT and try again.");
  assert.equal(CLAUDE_NOT_AUTHORIZED, "The Scavio connection is no longer authorized. Reconnect Scavio in Claude and try again.");
  assert.equal(notAuthorizedFor("Gemini"), "The Scavio connection is no longer authorized. Reconnect Scavio in Gemini and try again.");
});

test("/claude serves what /chatgpt serves, but social tools stay on v1 there", async () => {
  const claude = HOSTS.find((h) => h.id === "claude")!;
  const chatgpt = HOSTS.find((h) => h.id === "chatgpt")!;
  const other = (tools: { name: string }[]) => tools.filter((t) => !MOVED.test(t.name));
  assert.deepEqual(other(await listTools(claude)), other(await listTools(chatgpt)));
  assert.deepEqual(await toolNames(claude), await toolNames(chatgpt));
  assert.ok(!/chatgpt|openai/i.test(JSON.stringify(await listTools(claude))), "a tool text names another assistant");
  for (const t of await listTools(claude)) assert.ok(!JSON.stringify(t.inputSchema).includes('"ultra"'), `${t.name} offers ultra`);
});

test("a new host is one object: reviewed sets register the same tools under another app name", async () => {
  const minimal: HostProfile = { id: "testapp", clientSource: "scavio-mcp-testapp", register: reviewedMinimal("TestApp") };
  assert.deepEqual(await toolNames(minimal), [...MINIMAL_TOOLS].sort());

  const broad: HostProfile = { id: "testapp", clientSource: "scavio-mcp-testapp", register: chatgptPlugin("TestApp") };
  assert.deepEqual(await toolNames(broad), await toolNames(HOSTS.find((h) => h.id === "chatgpt")!));
});

/** The reviewed broad set, as served to every directory but /chatgpt. */
const BROAD: HostProfile = { id: "broad", clientSource: "scavio-mcp-broad", register: reviewedBroad("Broad") };

test("/chatgpt serves the reviewed broad set plus CHATGPT_ADDED, minus CHATGPT_REMOVED, and the others keep the broad set", async () => {
  const chatgpt = await hostToolSet(HOSTS.find((h) => h.id === "chatgpt")!);
  const broad = await toolNames(BROAD);
  const added = Object.keys(CHATGPT_ADDED);
  assert.ok(added.every((n) => !broad.includes(n)) && [...CHATGPT_REMOVED].every((n) => broad.includes(n)));
  assert.deepEqual(chatgpt.tools.map((t) => t.name).sort(), [...broad.filter((n) => !CHATGPT_REMOVED.has(n)), ...added].sort());
  assert.ok(![...CHATGPT_REMOVED].some((n) => JSON.stringify(chatgpt.tools).includes(n)), "a text names a removed tool");
});

test("tools added to /chatgpt name only tools ChatGPT has, and say nothing about pricing", async () => {
  const { tools } = await hostToolSet(HOSTS.find((h) => h.id === "chatgpt")!);
  const names = new Set(tools.map((t) => t.name));
  for (const tool of tools.filter((t) => t.name in CHATGPT_ADDED)) {
    const words = JSON.stringify([tool.description, tool.inputSchema]);
    for (const [ref] of words.matchAll(/\b(?:get|search|find|resolve)_[a-z0-9_]+\b/g)) assert.ok(names.has(ref), `${tool.name} names ${ref}`);
    assert.ok(!/credit|billed|charged|scrap|upstream/i.test(words), tool.name);
    assert.equal(tool.annotations?.readOnlyHint, true);
    for (const [param, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
      const { description = "" } = schema as { description?: string };
      assert.ok(description && !/e\.g\. (?:Pass|$)/.test(description), `${tool.name}.${param}: "${description}"`);
    }
  }
});

test("host ids are validated", () => {
  const ok = { clientSource: "scavio-mcp-x", register: reviewedMinimal("X") };
  assert.throws(() => validateHosts([{ ...ok, id: "Gemini" }]), /lowercase/);
  assert.throws(() => validateHosts([{ ...ok, id: "mcp" }]), /reserved/);
  assert.throws(() => validateHosts([{ ...ok, id: "a" }, { ...ok, id: "a" }]), /duplicate/);
  assert.throws(() => validateHosts([{ ...ok, id: "a", clientSource: "other" }]), /scavio-mcp-/);
  assert.doesNotThrow(() => validateHosts([{ ...ok, id: "gemini" }]));
});

test("/gemini serves the reviewed minimal set with its own source, wording and instructions", async () => {
  const gemini = HOSTS.find((h) => h.id === "gemini")!;
  assert.equal(gemini.clientSource, "scavio-mcp-gemini");
  assert.deepEqual(await toolNames(gemini), [...MINIMAL_TOOLS].sort());
  assert.ok(gemini.instructions && gemini.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block/i.test(gemini.instructions!));
  assert.equal(HOSTS.find((h) => h.id === "claude")!.instructions, undefined);
  assert.equal(HOSTS.find((h) => h.id === "chatgpt")!.instructions, undefined);
});

test("/perplexity serves the reviewed broad set with its own source, wording and instructions", async () => {
  const perplexity = HOSTS.find((h) => h.id === "perplexity")!;
  assert.equal(perplexity.clientSource, "scavio-mcp-perplexity");
  assert.deepEqual(await toolNames(perplexity), await toolNames(BROAD));
  assert.equal(notAuthorizedFor("Perplexity"), "The Scavio connection is no longer authorized. Reconnect Scavio in Perplexity and try again.");
  assert.ok(perplexity.instructions && perplexity.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape/i.test(perplexity.instructions!));
});

test("/manus serves the reviewed broad set with its own source, wording and instructions", async () => {
  const manus = HOSTS.find((h) => h.id === "manus")!;
  assert.equal(manus.clientSource, "scavio-mcp-manus");
  assert.deepEqual(await toolNames(manus), await toolNames(BROAD));
  assert.equal(notAuthorizedFor("Manus"), "The Scavio connection is no longer authorized. Reconnect Scavio in Manus and try again.");
  assert.ok(manus.instructions && manus.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape/i.test(manus.instructions!));
});

test("/mistral serves the reviewed broad set with its own source, wording and instructions", async () => {
  const mistral = HOSTS.find((h) => h.id === "mistral")!;
  assert.equal(mistral.clientSource, "scavio-mcp-mistral");
  assert.deepEqual(await toolNames(mistral), await toolNames(BROAD));
  assert.equal(notAuthorizedFor("Mistral Vibe"), "The Scavio connection is no longer authorized. Reconnect Scavio in Mistral Vibe and try again.");
  assert.ok(mistral.instructions && mistral.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape/i.test(mistral.instructions!));
});

test("/openbot serves the reviewed broad set with its own source, wording and instructions", async () => {
  const openbot = HOSTS.find((h) => h.id === "openbot")!;
  assert.equal(openbot.clientSource, "scavio-mcp-openbot");
  assert.deepEqual(await toolNames(openbot), await toolNames(BROAD));
  assert.equal(notAuthorizedFor("OpenBot"), "The Scavio connection is no longer authorized. Reconnect Scavio in OpenBot and try again.");
  assert.ok(openbot.instructions && openbot.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape/i.test(openbot.instructions!));
});

async function listTools(host: HostProfile) {
  const server = new McpServer({ name: "test", version: "0" });
  const client = new ScavioClient("sk_test_hosts", host.clientSource);
  host.register(server, () => client);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(b);
  const { tools } = await mcp.listTools();
  await mcp.close();
  return tools;
}

test("/muse serves exactly the read-only shopping set with its own source and instructions", async () => {
  const muse = HOSTS.find((h) => h.id === "muse")!;
  assert.equal(muse.clientSource, "scavio-mcp-muse");
  const tools = await listTools(muse);
  assert.deepEqual(tools.map((t) => t.name).sort(), [...SHOPPING_TOOLS].sort());
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, `${t.name} must be read-only`);
  assert.equal(notAuthorizedFor("Muse"), "The Scavio connection is no longer authorized. Reconnect Scavio in Muse and try again.");
  assert.ok(muse.instructions && muse.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape/i.test(muse.instructions!));
});

test("/muse text names no tool it does not serve, and no evasion, people or Meta-platform words", async () => {
  const tools = await listTools(HOSTS.find((h) => h.id === "muse")!);
  const served = new Set(tools.map((t) => t.name));
  const banned = /\bultra\b|captcha|prox(y|ies)|bypass|unblock|stealth|scrap(e|er|ing)|instagram|facebook|threads|messenger|linkedin|tiktok|follower/i;
  for (const t of tools) {
    const text = JSON.stringify({ d: t.description, s: t.inputSchema });
    const refs = (text.match(/\b(?:get|search)_[a-z_]+|\bgoogle_[a-z_]+/g) ?? []).filter((r) => !served.has(r) && !(r in ((t.inputSchema as { properties?: object }).properties ?? {})));
    assert.deepEqual(refs, [], `${t.name} references unserved tools`);
    assert.ok(!banned.test(text), `${t.name}: ${text.match(banned)?.[0]}`);
  }
});

test("/grokbuild serves the search set: the minimal tools plus search_google with the reviewed wording", async () => {
  const grokbuild = HOSTS.find((h) => h.id === "grokbuild")!;
  assert.equal(grokbuild.clientSource, "scavio-mcp-grokbuild");
  const tools = await listTools(grokbuild);
  assert.deepEqual(tools.map((t) => t.name).sort(), [...MINIMAL_TOOLS, "search_google"].sort());
  assert.deepEqual([...SEARCH_TOOLS].sort(), [...MINIMAL_TOOLS, "search_google"].sort());
  const search = tools.find((t) => t.name === "search_google")!;
  assert.equal(search.description, DESCRIPTIONS.search_google);
  for (const hidden of ["include_html", "location", "uule", "web_only", "resolve_goto"]) {
    assert.ok(!(hidden in (search.inputSchema.properties ?? {})), `search_google exposes ${hidden}`);
  }
  const enrich = tools.find((t) => t.name === "company_enrich")!;
  assert.ok(!("place_id" in (enrich.inputSchema.properties ?? {})), "company_enrich exposes place_id without Maps tools");
  assert.ok(tools.length <= 40, "Cursor sent only the first 40 tools");

  assert.equal(notAuthorizedFor("Grok Build"), "The Scavio connection is no longer authorized. Reconnect Scavio in Grok Build and try again.");
  assert.ok(grokbuild.instructions && grokbuild.instructions.length < 1000);
  assert.ok(!/ultra|captcha|proxy|block|scrape|twitter|\bx\.com/i.test(grokbuild.instructions!));
});

test("/chatgpt serves its own text for the tools OpenAI held", async () => {
  const { tools } = await hostToolSet(HOSTS.find((h) => h.id === "chatgpt")!);
  const inputs: Record<string, string[]> = {
    screenshot_url: ["mode", "url"],
  };
  assert.deepEqual(Object.keys(CHATGPT_OWN_TEXT).sort(), Object.keys(inputs).sort());
  for (const [name, expected] of Object.entries(inputs)) {
    const tool = tools.find((t) => t.name === name)!;
    assert.equal(tool.description, CHATGPT_OWN_TEXT[name].description);
    assert.deepEqual(Object.keys(tool.inputSchema.properties ?? {}).sort(), expected, name);
  }
});
