#!/usr/bin/env node
/**
 * Start the built HTTP server locally and capture, for every MCP endpoint:
 * the unauthenticated 401 + WWW-Authenticate header, the protected-resource
 * metadata document, and the full tools/list response. Writes one JSON file
 * per endpoint to the output directory (default test/fixtures/profiles).
 *
 * Used to prove a refactor of the profile routing changes nothing on the wire:
 * capture before, capture after, diff.
 *
 *   npm run build
 *   node scripts/capture-profiles.mjs [outDir]
 *
 * No real API key is needed: tools/list never calls the Scavio API.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2] ?? join(root, "test", "fixtures", "profiles");
const port = 3000 + Math.floor(Math.random() * 2000) + 1000;
const base = `http://127.0.0.1:${port}`;
const endpoints = (process.env.CAPTURE_ENDPOINTS ?? "mcp,chatgpt,claude").split(",");

const child = spawn(process.execPath, [join(root, "dist", "index.js")], {
  cwd: root,
  env: { ...process.env, TRANSPORT: "http", PORT: String(port), ISSUER_URL: "https://mcp.scavio.dev", SCAVIO_PLATFORMS: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start:\n${stderr}`);
}

async function rpc(path, body) {
  const r = await fetch(`${base}/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-api-key": "sk_capture_profiles",
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  // Streamable HTTP may answer as SSE: take the last data: line.
  const data = text.includes("data:") ? text.split("\n").filter((l) => l.startsWith("data:")).pop().slice(5) : text;
  return JSON.parse(data);
}

try {
  await waitUp();
  mkdirSync(outDir, { recursive: true });
  for (const ep of endpoints) {
    const unauth = await fetch(`${base}/${ep}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const meta = await fetch(`${base}/.well-known/oauth-protected-resource/${ep}`);
    await rpc(ep, {
      jsonrpc: "2.0", id: 0, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "capture", version: "0" } },
    });
    const list = await rpc(ep, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    const out = {
      endpoint: `/${ep}`,
      unauthorized: { status: unauth.status, wwwAuthenticate: unauth.headers.get("www-authenticate") },
      resourceMetadata: { status: meta.status, body: meta.ok ? await meta.json() : null },
      toolCount: list.result?.tools?.length ?? null,
      toolsListBytes: JSON.stringify(list.result).length,
      tools: list.result?.tools ?? list,
    };
    writeFileSync(join(outDir, `${ep}.json`), JSON.stringify(out, null, 2) + "\n");
    console.log(`/${ep}: ${out.toolCount} tools, ${out.toolsListBytes} bytes, 401=${out.unauthorized.status}, metadata=${out.resourceMetadata.status}`);
  }
} finally {
  child.kill();
}
