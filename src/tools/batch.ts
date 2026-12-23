import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { shapeResponse, trimResponse } from "../lib/trim-response.js";
import { MAX_WAIT_SECONDS, MCP_RESULTS_DEFAULT_LIMIT, POLL_INTERVAL_MS, TERMINAL_STATUSES, createdButUnread } from "../lib/web-jobs.js";

// The Batch API (backend/src/routes/batch.ts): many calls to any data endpoint
// as one background job. Schemas mirror the route: same names and ranges, no
// .default(). MCP-only knobs (wait_seconds, max_response_chars) are stripped
// before the request.

const PRICING = "Each item costs what the single call costs when it runs; failed/skipped items, polling and cancel are free.";
const CAPS = "Max items per batch: Free 25, PAYG 2k, Hobby 1k, Project 2k, Bootstrap 5k, Startup+ 10k.";
const DEFAULT_RESPONSE_CHARS = 4000;
const DEFAULT_CREATE_WAIT = 30;

const item = z.object({
  endpoint: z.string().min(1).max(120).describe("Endpoint path, e.g. \"/api/v1/walmart/product\"."),
  body: z.record(z.string(), z.unknown()).optional().describe("The JSON body you would send to that endpoint."),
  ref: z.union([z.string().max(128), z.number()]).optional().describe("Your id for the item, echoed in its result."),
});
const matrix = z.object({
  endpoint: z.string().min(1).max(120),
  body: z.record(z.string(), z.unknown()).optional().describe("Fields every item shares."),
  expand: z.record(z.string(), z.array(z.union([z.string(), z.number(), z.boolean()])).min(1).max(10000))
    .describe("Body fields to vary; one item per combination, e.g. {product_id:[...], store_id:[...]}."),
});
const batchId = z.string().min(1).max(64).describe("Batch id (bat_...) from create_api_batch.");
const maxResponseChars = z.number().int().min(200).max(200000).optional()
  .describe(`Clip each item's response JSON to this many chars (default ${DEFAULT_RESPONSE_CHARS}).`);

type Summary = { status?: string; queued?: number; running?: number; [k: string]: unknown };
type Item = { response?: unknown; [k: string]: unknown };
type StatusBody = { data?: Summary & { results?: Item[]; next_cursor?: string | null } };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const finished = (s?: Summary) => !!s && TERMINAL_STATUSES.has(s.status ?? "") && !s.queued && !s.running;

function statusPath(id: string, q: { cursor?: string; limit?: number; status?: string; include_response?: boolean }): string {
  const p = new URLSearchParams();
  if (q.cursor !== undefined) p.set("cursor", q.cursor);
  p.set("limit", String(q.limit ?? MCP_RESULTS_DEFAULT_LIMIT));
  if (q.status !== undefined) p.set("status", q.status);
  if (q.include_response !== undefined) p.set("include_response", String(q.include_response));
  return `/api/v1/batch/${encodeURIComponent(id)}?${p.toString()}`;
}

/** Clip each item's response so one page of a big batch cannot flood the context. */
function shapeStatus(raw: StatusBody, maxChars = DEFAULT_RESPONSE_CHARS): unknown {
  const data = raw.data ?? {};
  const results = (data.results ?? []).map((it) => {
    if (it.response === undefined) return it;
    const json = JSON.stringify(it.response);
    if (json.length <= maxChars) return { ...it, response: shapeResponse(it.response) };
    return { ...it, response: json.slice(0, maxChars), response_truncated: true, response_chars: json.length };
  });
  return { data: { ...data, results } };
}

async function waitFor(client: ScavioClient, id: string, seconds: number): Promise<Summary | undefined> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const s = await client.get<StatusBody>(statusPath(id, { limit: 1, include_response: false }));
    const { results: _r, next_cursor: _c, ...summary } = s.data ?? {};
    if (finished(summary)) return summary;
    const left = deadline - Date.now();
    if (left <= 0) return summary;
    await sleep(Math.min(POLL_INTERVAL_MS, left));
  }
}

export function registerBatchTools(server: McpServer, getClient: () => ScavioClient) {
  server.tool(
    "create_api_batch",
    `Run many calls to any Scavio data endpoint as ONE background job instead of calling a tool in a loop: a list of requests, a matrix (every product x every store), or both. Use for 20+ similar calls. Waits up to wait_seconds: returns the first results if done, else the batch id for get_api_batch. ${PRICING} ${CAPS}`,
    {
      requests: z.array(item).max(10000).optional().describe("Items, each {endpoint, body, ref}. Send requests, a matrix, or both."),
      matrix: matrix.optional(),
      webhook_url: z.string().max(2048).optional().describe("Optional https URL for one signed POST when the batch ends."),
      max_concurrency: z.number().int().min(1).max(50).optional().describe("Items at once; default plan concurrency minus one."),
      idempotency_key: z.string().max(255).optional().describe("Optional; the same key within 24h returns the original batch."),
      wait_seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional()
        .describe(`Seconds to wait for the batch to finish (default ${DEFAULT_CREATE_WAIT}).`),
      max_response_chars: maxResponseChars,
    },
    async (params) => {
      try {
        const { wait_seconds, max_response_chars, idempotency_key, ...rest } = params;
        const body = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
        const headers = idempotency_key ? { "Idempotency-Key": idempotency_key } : undefined;
        const client = getClient();
        const created = await client.post<{ data: { id: string; webhook_secret?: string } }>("/api/v1/batch", body, headers);
        const id = created.data.id;
        const wait = wait_seconds ?? DEFAULT_CREATE_WAIT;
        let summary: Summary | undefined;
        try {
          summary = wait > 0 ? await waitFor(client, id, wait) : undefined;
          if (finished(summary)) {
            const status = await client.get<StatusBody>(statusPath(id, {}));
            const shaped = shapeStatus(status, max_response_chars) as Record<string, unknown>;
            return text(created.data.webhook_secret ? { ...shaped, webhook_secret: created.data.webhook_secret } : shaped);
          }
        } catch (err) {
          return text(createdButUnread(created, id, "get_api_batch", err));
        }
        return text({
          ...(shapeResponse(created) as Record<string, unknown>),
          ...(summary ? { progress: summary } : {}),
          _hint: `Batch ${id} is still running. Call get_api_batch with id="${id}" (wait_seconds up to ${MAX_WAIT_SECONDS} to wait) for progress and results.`,
        });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_api_batch",
    `A batch's live progress (succeeded/failed/skipped/queued/running, credits used) and its items in input order with each endpoint's response, paged by cursor (next_cursor null on the last page). Can wait for it to finish. Free.`,
    {
      id: batchId,
      cursor: z.string().max(20).optional().describe("next_cursor from the previous call."),
      limit: z.number().int().min(1).max(100).optional().describe(`Items per call (default ${MCP_RESULTS_DEFAULT_LIMIT} here).`),
      status: z.enum(["queued", "running", "succeeded", "failed", "skipped"]).optional().describe("Only items with this status."),
      include_response: z.boolean().optional().describe("false = items without responses. Default true."),
      wait_seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional().describe("Seconds to wait for the batch to finish (default 0)."),
      max_response_chars: maxResponseChars,
    },
    async ({ id, wait_seconds, max_response_chars, ...q }) => {
      try {
        const client = getClient();
        if (wait_seconds && wait_seconds > 0) await waitFor(client, id, wait_seconds);
        return text(shapeStatus(await client.get<StatusBody>(statusPath(id, q)), max_response_chars));
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "cancel_api_batch",
    `Stop a running batch: items not started are skipped and never billed; running items finish. Results so far stay readable 7 days. 409 if already finished. Free.`,
    { id: batchId },
    async ({ id }) => {
      try {
        return trimResponse(await getClient().delete(`/api/v1/batch/${encodeURIComponent(id)}`));
      } catch (err) {
        return handleApiError(err);
      }
    },
  );
}
