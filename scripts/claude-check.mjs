#!/usr/bin/env node
/**
 * Verify that /claude serves exactly the /chatgpt tools (owner, 2026-12-22) with
 * its own sign-in metadata, reconnect wording and client source. The rules for
 * the shared tools themselves are in chatgpt-check.mjs. Starts the built HTTP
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
  const chatgpt = (await rpc(port, "/chatgpt", "tools/list", {}, key)).body.result.tools;
  const only = (a, b) => a.map((t) => t.name).filter((n) => !b.some((t) => t.name === n));
  check(
    JSON.stringify(tools) === JSON.stringify(chatgpt),
    "same tools, text and inputs as /chatgpt",
    `only claude: ${only(tools, chatgpt).join(", ")}; only chatgpt: ${only(chatgpt, tools).join(", ")}`,
  );
  check(tools.length > 300, "the full set is served", `got ${tools.length}`);
  console.log(`      ${tools.length} tools, ${(Buffer.byteLength(JSON.stringify(tools)) / 1024).toFixed(1)}KB`);
  check(!tools.some((t) => t.name === "company_enrich"), "company_enrich not served");
  check(!tools.some((t) => t.inputSchema?.properties?.mode?.enum?.includes("ultra")), "no 'ultra' mode");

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
  const r402 = await call("sk_broke", "extract_url", { url: "https://example.com" });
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
