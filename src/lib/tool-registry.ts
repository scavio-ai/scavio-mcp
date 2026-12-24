/**
 * Tool sets built once per process and shared by every request.
 *
 * The HTTP server is stateless, so each request gets its own protocol server.
 * It used to register every tool on it too: ~75 MB of zod schemas per /chatgpt
 * request, which ran the process out of memory ~135 times between 2026-12-07 and
 * 2026-12-18. Now the definitions are built on a throwaway McpServer, listed
 * once, and a request only looks them up.
 *
 * A shared handler must not capture a user, so getClient() reads the client of
 * the current request from AsyncLocalStorage. It throws outside a request
 * rather than falling back to anyone's key.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
  type JSONRPCMessage,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import type { ScavioClient } from "./client.js";
import { canRetryOnV1, route } from "./previous-tools.js";
import { repairArgs, type ArgIssue } from "./repair-args.js";

export type RegisterTools = (server: McpServer, getClient: () => ScavioClient) => void;

export interface ToolSet {
  /** The tools/list entries, exactly as the SDK serialises them. */
  readonly tools: readonly Tool[];
  readonly byName: ReadonlyMap<string, RegisteredTool>;
  /** Finds a tool that runs when called by name but is not in the list. */
  readonly unlisted?: (name: string) => Promise<RegisteredTool | undefined>;
  /** The version of a tool that callers with an older copy of the list expect (lib/previous-tools.ts). */
  readonly previous?: ReadonlyMap<string, RegisteredTool>;
}

export const INVALID_ARGUMENTS = "Input validation error: Invalid arguments for tool";

export interface RequestContext {
  client: ScavioClient;
  /** X-Client-Source of the endpoint, for logs. */
  source: string;
  /** Search mode: the only platforms this connection asked for. Unset = all. */
  platforms?: ReadonlySet<string>;
  /** Text for a key that stopped working, when the endpoint belongs to one app. */
  notAuthorized?: string;
  /** Text for a call the account has no credits for, when the endpoint has its own. */
  outOfCredits?: string;
}

const requests = new AsyncLocalStorage<RequestContext>();

export const currentRequest = (): RequestContext | undefined => requests.getStore();

function requestClient(): ScavioClient {
  const ctx = requests.getStore();
  if (!ctx) throw new Error("No request context: tool handlers run only through callTool()");
  return ctx.client;
}

/** tools/list of a server, as raw JSON-RPC so no client-side parsing can alter an entry. */
async function listRaw(server: McpServer): Promise<Tool[]> {
  const [client, transport] = InMemoryTransport.createLinkedPair();
  const reply = new Promise<Tool[]>((resolve, reject) => {
    client.onmessage = (m: JSONRPCMessage) => {
      if ("error" in m) reject(new Error(m.error.message));
      else if ("result" in m) resolve((m.result as { tools: Tool[] }).tools);
    };
  });
  await server.connect(transport);
  await client.start();
  await client.send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
  const tools = await reply;
  await server.close();
  return tools;
}

export async function buildToolSet(register: RegisterTools): Promise<ToolSet> {
  const template = new McpServer({ name: "tool-registry", version: "0" });
  const registered = new Map<string, RegisteredTool>();
  const recording = new Proxy(template, {
    get(target, prop, receiver) {
      if (prop !== "tool") return Reflect.get(target, prop, receiver);
      return (name: string, ...rest: unknown[]) => {
        const tool: RegisteredTool = Reflect.apply(target.tool, target, [name, ...rest]);
        registered.set(name, tool);
        return tool;
      };
    },
  });
  register(recording, requestClient);
  const tools = await listRaw(template);
  // A profile may have removed tools after registering them: the list decides what is served.
  const byName = new Map(tools.map((t) => [t.name, registered.get(t.name)!]));
  for (const [name, tool] of byName) if (!tool) throw new Error(`[scavio-mcp] listed tool ${name} was not recorded`);
  return { tools, byName };
}

const cache = new Map<string, Promise<ToolSet>>();

/** The tool set for `key`, built on first use. Keys must come from a fixed list, never from a caller. */
export function sharedToolSet(key: string, register: RegisterTools): Promise<ToolSet> {
  let set = cache.get(key);
  if (!set) {
    set = buildToolSet(register);
    cache.set(key, set);
    set.catch(() => cache.delete(key));
  }
  return set;
}

export function mergeToolSets(sets: readonly ToolSet[]): ToolSet {
  return { tools: sets.flatMap((s) => s.tools), byName: new Map(sets.flatMap((s) => [...s.byName])) };
}

/**
 * One line per call whose arguments needed help. Field names only, taken from
 * the tool's own schema: a value, or a key the caller made up, is never logged.
 */
function logArgs(event: "tool_args_rejected" | "tool_args_repaired", ctx: RequestContext, name: string, shape: object, issues: readonly ArgIssue[]): void {
  const fields = [...new Set(issues.map((i) => {
    const field = String(i.path[0] ?? "");
    return `${Object.hasOwn(shape, field) ? field : "(other)"}:${i.code ?? "invalid"}`;
  }))];
  console.error(JSON.stringify({ event, source: ctx.source, tool: name, fields }));
}

async function parseArgs(name: string, schema: z.ZodObject, args: unknown, ctx: RequestContext): Promise<Record<string, unknown>> {
  const input = args ?? {};
  const first = await schema.safeParseAsync(input);
  if (first.success) return first.data;
  const issues = first.error.issues as ArgIssue[];
  const repaired = repairArgs(input, issues);
  if (repaired) {
    const second = await schema.safeParseAsync(repaired);
    if (second.success) {
      logArgs("tool_args_repaired", ctx, name, schema.shape, issues);
      return second.data;
    }
  }
  logArgs("tool_args_rejected", ctx, name, schema.shape, issues);
  // Same text as the SDK's own validation error.
  throw new McpError(ErrorCode.InvalidParams, `${INVALID_ARGUMENTS} ${name}: ${first.error.message}`);
}

async function runTool(tool: RegisteredTool, name: string, args: unknown, ctx: RequestContext, extra: unknown): Promise<CallToolResult> {
  const handler = tool.handler as (...a: unknown[]) => Promise<CallToolResult>;
  const schema = tool.inputSchema as z.ZodObject | undefined;
  if (!schema) return requests.run(ctx, () => handler(extra));
  const parsed = await parseArgs(name, schema, args, ctx);
  return requests.run(ctx, () => handler(parsed, extra));
}

/** Run one tool for one request. Mirrors McpServer: a failure is a tool result the model can read. */
export async function callTool(set: ToolSet, name: string, args: unknown, ctx: RequestContext, extra: unknown): Promise<CallToolResult> {
  try {
    const tool = set.byName.get(name) ?? (await requests.run(ctx, async () => set.unlisted?.(name)));
    if (!tool) throw new McpError(ErrorCode.InvalidParams, `Tool ${name} not found`);
    const old = set.previous?.get(name);
    if (!old) return await runTool(tool, name, args, ctx, extra);
    const to = route(args, tool, old);
    if (to.v1) return await runTool(old, name, args, ctx, extra);
    const startedAt = Date.now();
    const result = await runTool(tool, name, to.args, ctx, extra);
    return canRetryOnV1(result, to.args, old, startedAt) ? await runTool(old, name, to.args, ctx, extra) : result;
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
  }
}

/** The protocol server for one request, serving a shared tool set. */
export function createRequestServer(
  info: { name: string; version: string },
  set: ToolSet,
  ctx: RequestContext,
  instructions?: string,
): Server {
  const server = new Server(info, { capabilities: { tools: { listChanged: true } }, ...(instructions ? { instructions } : {}) });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: set.tools as Tool[] }));
  server.setRequestHandler(CallToolRequestSchema, (request, extra) =>
    callTool(set, request.params.name, request.params.arguments, ctx, extra),
  );
  return server;
}
