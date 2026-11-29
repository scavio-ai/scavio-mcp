#!/usr/bin/env node
/**
 * Verify the /claude profile against the Claude directory policy findings it
 * was built for (see src/tools/claude-directory.ts). Starts the built HTTP
 * server on a local port and talks MCP to it; exits non-zero on any failure.
 *
 *   npm run build
 *   node scripts/claude-check.mjs
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "index.js");

const EXPECTED = [
  "search_google", "google_news", "company_enrich", "extract_url", "map_website", "crawl_website",
  "get_crawl_status", "cancel_crawl", "batch_extract", "get_batch_status", "cancel_batch", "get_usage",
];
// Anti-bot features, bypass instructions, and named platforms as the product.
const BANNED = new RegExp(
  [
    "\\bultra\\b", "hardest", "\\bblock(ed|s|ing)?\\b", "anti-?bot", "\\bbot\\b", "captcha", "challenge",
    "stealth", "prox(y|ies)", "residential", "rotat", "bypass", "evade", "evasion", "unblock", "fingerprint",
    "cloudflare", "login wall", "fresh browser", "retry .* (tier|mode)", "escalate",
    "amazon", "walmart", "tiktok", "instagram", "youtube", "reddit", "linkedin", "twitter", "\\bx\\.com",
    "\\bmaps\\b", "place_id", "shopping", "scrap(e|er|ing)",
    "\\b\\d+\\s*cr\\b", "PRICE-BEARING",
  ].join("|"),
  "i",
);

let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok || !detail ? "" : `\n      ${detail}`}`);
  if (!ok) failures++;
};

function startServer(port, extraEnv = {}) {
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env: { ...process.env, TRANSPORT: "http", PORT: String(port), ...extraEnv },
    stdio: ["ignore", "ignore", "pipe"],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
    child.stderr.on("data", (d) => {
      if (String(d).includes("started (http)")) {
        clearTimeout(timer);
        resolve(child);
      }
    });
  });
}

async function rpc(port, path, method, params, apiKey) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(apiKey ? { "x-api-key": apiKey } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return { status: res.status, headers: res.headers, body: line ? JSON.parse(line.slice(6)) : text };
}

/** Every model-readable string in a JSON schema: descriptions, titles, enum values. */
function schemaTexts(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => schemaTexts(n, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if ((k === "description" || k === "title") && typeof v === "string") out.push(v);
      else if (k === "enum" && Array.isArray(v)) out.push(...v.map(String));
      else schemaTexts(v, out);
    }
  }
  return out;
}

const children = [];
let fakeApi;
const seenSources = new Set();
try {
  const port = 3921;
  children.push(await startServer(port));
  const key = "sk_test_claude_check";

  const unauth = await rpc(port, "/claude", "tools/list", {});
  check(unauth.status === 401, "/claude without a key is 401");
  check(
    (unauth.headers.get("www-authenticate") ?? "").includes("/.well-known/oauth-protected-resource/claude"),
    "401 points at the /claude resource metadata",
    unauth.headers.get("www-authenticate") ?? "",
  );
  const meta = await (await fetch(`http://127.0.0.1:${port}/.well-known/oauth-protected-resource/claude`)).json();
  check(meta.resource?.endsWith("/claude"), "resource metadata names the /claude resource", JSON.stringify(meta));

  const tools = (await rpc(port, "/claude", "tools/list", {}, key)).body.result.tools;
  const names = tools.map((t) => t.name).sort();
  check(
    JSON.stringify(names) === JSON.stringify([...EXPECTED].sort()),
    `exactly the ${EXPECTED.length} expected tools`,
    names.join(", "),
  );
  console.log(`      ${names.length} tools, ${(Buffer.byteLength(JSON.stringify(tools)) / 1024).toFixed(1)}KB`);
  for (const t of tools) {
    const a = t.annotations ?? {};
    check(
      ["readOnlyHint", "destructiveHint", "openWorldHint"].every((h) => typeof a[h] === "boolean"),
      `${t.name}: explicit boolean hints`,
      JSON.stringify(a),
    );
    const texts = [t.description ?? "", t.title ?? "", a.title ?? "", ...schemaTexts(t.inputSchema)];
    const hit = texts.find((s) => BANNED.test(s));
    check(!hit, `${t.name}: no anti-bot, bypass, platform or pricing text`, hit && `${hit.match(BANNED)[0]} in: ${hit}`);
  }
  const enrich = tools.find((t) => t.name === "company_enrich");
  check(enrich?.inputSchema?.required?.includes("url"), "company_enrich: url required", JSON.stringify(enrich?.inputSchema?.required));

  const defaults = (await rpc(port, "/mcp", "tools/list", {}, key)).body.result.tools;
  check(defaults.length > 100, "/mcp still serves the full default set", `got ${defaults.length}`);
  const extractDefault = defaults.find((t) => t.name === "extract_url");
  check(/ultra/.test(JSON.stringify(extractDefault)), "/mcp extract_url unchanged (still offers ultra)");
  const chatgpt = (await rpc(port, "/chatgpt", "tools/list", {}, key)).body.result.tools;
  check(chatgpt.length > 300, "/chatgpt unchanged", `got ${chatgpt.length}`);

  // Error rewrites and client tagging, against a fake API.
  fakeApi = createServer((req, res) => {
    const status = req.headers.authorization === "Bearer sk_revoked" ? 401 : 402;
    seenSources.add(req.headers["x-client-source"]);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: status === 401 ? "Unauthorized" : "Insufficient credits", billing_url: "https://dashboard.scavio.dev/billing" }));
  });
  await new Promise((r) => fakeApi.listen(3923, "127.0.0.1", r));
  const errPort = 3922;
  children.push(await startServer(errPort, { SCAVIO_API_BASE_URL: "http://127.0.0.1:3923" }));
  const call = async (k, name, args) => (await rpc(errPort, "/claude", "tools/call", { name, arguments: args }, k)).body;
  const r402 = await call("sk_broke", "search_google", { query: "x" });
  const t402 = r402.result?.content?.[0]?.text ?? JSON.stringify(r402);
  check(r402.result?.isError === true && !/https?:\/\//.test(t402), "402 text has no link", t402);
  const r401 = await call("sk_revoked", "extract_url", { url: "https://example.com" });
  const t401 = JSON.stringify(r401);
  check(/Reconnect Scavio in Claude/.test(t401), "401 text tells the user to reconnect in Claude", t401);
  check(seenSources.size === 1 && seenSources.has("scavio-mcp-claude"), "calls are tagged X-Client-Source: scavio-mcp-claude", [...seenSources].join(", "));
} catch (err) {
  console.error(err);
  failures++;
} finally {
  for (const c of children) c.kill();
  fakeApi?.close();
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
