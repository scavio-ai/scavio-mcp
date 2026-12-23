import { test } from "node:test";
import assert from "node:assert/strict";
import { ScavioClient } from "../src/lib/client.js";
import { callTool } from "../src/lib/tool-registry.js";
import { platformToolSet } from "../src/tools/shared.js";

const ctx = { client: new ScavioClient("sk_jobs", "scavio-mcp-remote"), source: "scavio-mcp-remote" };
const JOBS = [
  { tool: "create_api_batch", args: { requests: [{ endpoint: "/api/v1/walmart/product", body: {} }] }, next: "get_api_batch" },
  { tool: "crawl_website", args: { url: "https://example.com" }, next: "get_crawl_status" },
  { tool: "batch_extract", args: { urls: ["https://example.com"] }, next: "get_batch_status" },
];

/** Runs a job tool against an API that creates the job, then answers each status read in turn. */
async function start(tool: string, args: object, reads: (() => Response)[], created?: () => Response) {
  const original = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    if (init.method !== "POST") return reads.shift()!();
    posts++;
    return created?.() ?? Response.json({ data: { id: "job_1", status: "queued", webhook_secret: "whsec_once" } });
  }) as typeof fetch;
  try {
    const result = await callTool(await platformToolSet("extract,batch"), tool, { ...args, webhook_url: "https://example.com/hook" }, ctx, {});
    return { result, text: (result.content as { text: string }[])[0].text, posts };
  } finally {
    globalThis.fetch = original;
  }
}

const done = () => Response.json({ data: { status: "completed", queued: 0, running: 0 } });
const FAILURES: Record<string, () => (() => Response)[]> = {
  "rate limited": () => [() => Response.json({ error: "Too Many Requests" }, { status: 429 })],
  "server error": () => [() => Response.json({ error: "down" }, { status: 502 })],
  "key refused": () => [() => Response.json({ error: "no" }, { status: 401 })],
  "network error": () => [() => { throw new TypeError("fetch failed"); }],
  "results unreadable after the job ended": () => [done, () => Response.json({ error: "down" }, { status: 502 })],
};

for (const { tool, args, next } of JOBS) {
  for (const [name, reads] of Object.entries(FAILURES)) {
    test(`${tool} keeps the job id and webhook secret: ${name}`, async () => {
      const { result, text, posts } = await start(tool, args, reads());
      assert.notEqual(result.isError, true);
      const out = JSON.parse(text);
      assert.equal(out.data.id, "job_1");
      assert.equal(out.data.webhook_secret, "whsec_once");
      assert.ok(out.status_error);
      assert.match(out._hint, new RegExp(`${next} with id="job_1"`));
      assert.equal(posts, 1);
    });
  }

  test(`${tool} still reports an error when the job was not created`, async () => {
    const { result } = await start(tool, args, [], () => Response.json({ error: "bad" }, { status: 400 }));
    assert.equal(result.isError, true);
  });
}
