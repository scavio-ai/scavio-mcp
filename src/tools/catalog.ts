/**
 * Search mode, what /mcp serves unless a connection picks its own platforms: a dozen tools in tools/list that reach
 * every platform. search_tools finds a tool, list_tools names them all,
 * get_tool_details returns the inputs, call_tool runs one. The full list is ~1.3M tokens; this is ~4k.
 *
 * call_tool only runs read-only tools, so a client's approval settings stay
 * honest: anything that starts or cancels a job is its own listed tool.
 * Not for the directory endpoints in src/hosts: OpenAI's guidelines rule out
 * discovery plus a generic executor for tools its reviewers did not see.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { buildToolSet, callTool, currentRequest, INVALID_ARGUMENTS, sharedToolSet, type ToolSet } from "../lib/tool-registry.js";
import { ToolSearch, type SearchEntry } from "../lib/tool-search.js";
import { DEFAULT_PLATFORMS, PLATFORM_KEYS, registerPlatform, registerUsage, resolvePlatforms } from "./index.js";
import { PLATFORM_INFO } from "./platform-aliases.js";
import { platformToolSet } from "./shared.js";

/** Listed as they are: the two most used tools, then everything that is not read-only or only makes sense beside it. */
export const SEARCH_MODE_DIRECT = [
  "search_google",
  "extract_url",
  "crawl_website",
  "get_crawl_status",
  "cancel_crawl",
  "create_api_batch",
  "get_api_batch",
  "cancel_api_batch",
  "get_usage",
] as const;

/** Extract's own batch tools: create_api_batch covers them, so search does not offer both. Still callable by name. */
const NOT_OFFERED = new Set(["batch_extract", "get_batch_status", "cancel_batch"]);

export const SEARCH_MODE_INSTRUCTIONS =
  `Scavio returns live public web data from ${PLATFORM_KEYS.length} platforms. Only a few tools are listed; the rest are found with search_tools, or with list_tools for every name on a site. ` +
  "Steps: search_tools with what you need and the site name, then get_tool_details if the inputs are not clear from the result, then call_tool. " +
  "Reuse a tool you already found without searching again. Each call_tool uses the user's credits at the price in the tool's description; searching and reading details are free.";

interface CatalogEntry extends SearchEntry {
  tool: Tool;
  readOnly: boolean;
  inputs: string;
}

interface Catalog {
  byName: ReadonlyMap<string, CatalogEntry>;
  search: ToolSearch;
}

/** "query*, sort_by(price_low|price_high), page": enough to call most tools without asking for the details. */
function inputSummary(tool: Tool): string {
  const required = new Set(tool.inputSchema.required ?? []);
  const properties = (tool.inputSchema.properties ?? {}) as Record<string, { enum?: unknown[] }>;
  const names = Object.keys(properties).sort((a, b) => Number(required.has(b)) - Number(required.has(a)));
  const shown = names.slice(0, 12).map((n) => {
    // Models guess a missing option ("price_low_to_high"), so short lists of allowed values are spelled out.
    const options = properties[n].enum?.join("|") ?? "";
    return `${n}${required.has(n) ? "*" : ""}${options && options.length <= 90 ? `(${options})` : ""}`;
  });
  return shown.join(", ") + (names.length > shown.length ? `, +${names.length - shown.length} more` : "");
}

let catalog: Promise<Catalog> | undefined;

/**
 * Text and JSON schemas of every tool. Each platform's zod schemas (most of the
 * memory) are dropped once listed, and built again only if one of its tools is called.
 */
export function loadCatalog(): Promise<Catalog> {
  catalog ??= (async () => {
    const byName = new Map<string, CatalogEntry>();
    for (const platform of PLATFORM_KEYS) {
      const set = await buildToolSet((server, getClient) => registerPlatform(server, getClient, platform));
      for (const tool of set.tools) {
        byName.set(tool.name, {
          name: tool.name,
          platform,
          title: tool.title ?? tool.name,
          description: tool.description ?? "",
          params: Object.keys(tool.inputSchema.properties ?? {}),
          tool,
          readOnly: tool.annotations?.readOnlyHint === true,
          inputs: inputSummary(tool),
        });
      }
    }
    const offered = [...byName.values()].filter((e) => !NOT_OFFERED.has(e.name));
    return { byName, search: new ToolSearch(offered, PLATFORM_INFO, new Set(DEFAULT_PLATFORMS)) };
  })();
  catalog.catch(() => (catalog = undefined));
  return catalog;
}

const json = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const failed = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

const firstSentences = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = cut.lastIndexOf(". ");
  return end > max / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}...`;
};

const inScope = (entry: CatalogEntry): boolean => currentRequest()?.platforms?.has(entry.platform) ?? true;

async function unknownTool(name: string): Promise<CallToolResult> {
  const { search } = await loadCatalog();
  const near = search.search(name.replaceAll("_", " "), 5, currentRequest()?.platforms).hits.map((h) => h.name);
  return failed(`No tool named "${name}".${near.length ? ` Closest: ${near.join(", ")}.` : ""} Use search_tools to find the right one.`);
}

function registerCatalogTools(server: McpServer): void {
  const free = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

  server.tool(
    "search_tools",
    `Find Scavio tools for a task. Scavio reads live public web data from ${PLATFORM_KEYS.length} platforms: search engines, social networks, online stores, real estate, cars, jobs, travel, reviews, ads and company filings. ` +
      "Describe the data you need and name the site when you know it, e.g. 'walmart product reviews' or 'homes for sale zillow'. " +
      "Returns tool names with their inputs (* = required, allowed values in brackets) to run with call_tool. Free.",
    {
      query: z.string().min(1).max(300).describe("What you need, with the site name if known."),
      limit: z.number().int().min(1).max(20).optional().describe("Tools to return, default 8."),
    },
    { title: "Search Tools", ...free },
    async ({ query, limit }) => {
      const { byName, search } = await loadCatalog();
      const ctx = currentRequest();
      const { hits, platforms } = search.search(query, limit ?? 8, ctx?.platforms);
      // Names only: what the user asked for is not logged.
      console.error(JSON.stringify({ event: "tool_search", source: ctx?.source, results: hits.length, top: hits[0]?.name ?? null, platforms }));
      if (hits.length === 0) {
        return json({ tools: [], note: "Nothing matched. Try the site name plus one word for the data. For a site Scavio has no tool for, extract_url reads any web page." });
      }
      const shown = new Set(hits.map((h) => h.name));
      const site = platforms[0];
      const more = site
        ? [...byName.values()].filter((e) => e.platform === site && !shown.has(e.name) && !NOT_OFFERED.has(e.name)).map((e) => e.name)
        : [];
      return json({
        tools: hits.map((h) => {
          const e = byName.get(h.name)!;
          return { name: e.name, platform: e.platform, description: firstSentences(e.description, 240), inputs: e.inputs };
        }),
        ...(more.length ? { [`more_${site}_tools`]: more } : {}),
      });
    },
  ).update({ title: "Search Tools" });

  server.tool(
    "list_tools",
    "List the names of every tool for one or more sites, or of all tools when no site is given (long: about 13k tokens, so name the site if you can). " +
      "Use it to see everything a site offers, or when search_tools did not return the right tool. Then get_tool_details and call_tool. Free.",
    { site: z.string().min(1).max(200).optional().describe("Site name or names, e.g. 'youtube' or 'walmart, target'. Omit for all sites.") },
    { title: "List Tools", ...free },
    async ({ site }) => {
      const { byName, search } = await loadCatalog();
      const groups = new Map<string, string[]>();
      for (const e of byName.values()) {
        if (NOT_OFFERED.has(e.name) || !inScope(e)) continue;
        groups.set(e.platform, [...(groups.get(e.platform) ?? []), e.name]);
      }
      const asked = site ? search.sitesIn(site).filter((k) => groups.has(k)) : [...groups.keys()];
      if (asked.length === 0) {
        return failed(`No tools for "${site}". Sites: ${[...groups.keys()].join(", ")}. For any other site, extract_url reads a web page.`);
      }
      // One line per site, full names: a shortened name would have to be rebuilt before it can be called.
      return { content: [{ type: "text", text: asked.map((k) => `${k}: ${groups.get(k)!.join(" ")}`).join("\n") }] };
    },
  ).update({ title: "List Tools" });

  server.tool(
    "get_tool_details",
    "Get the full description and input schema of tools found with search_tools. Needed only when the inputs are not clear from the search result. Free.",
    { names: z.array(z.string().max(100)).min(1).max(5).describe("Tool names from search_tools.") },
    { title: "Get Tool Details", ...free },
    async ({ names }) => {
      const { byName } = await loadCatalog();
      const found = names.map((n) => byName.get(n)).filter((e): e is CatalogEntry => e !== undefined && inScope(e));
      if (found.length === 0) return unknownTool(names[0]);
      const missing = names.filter((n) => !found.some((e) => e.name === n));
      return json({
        tools: found.map((e) => ({ name: e.name, description: e.description, input_schema: e.tool.inputSchema })),
        ...(missing.length ? { not_found: missing } : {}),
      });
    },
  ).update({ title: "Get Tool Details" });

  server.tool(
    "call_tool",
    "Run a Scavio tool found with search_tools and return its result. Read-only: it fetches public data and changes nothing. " +
      "Costs the credits stated in that tool's description. If the inputs are wrong, the reply contains the input schema so you can correct the call.",
    {
      name: z.string().max(100).describe("Tool name from search_tools, e.g. 'get_walmart_product'."),
      arguments: z.record(z.string(), z.unknown()).optional().describe("The tool's inputs as an object, e.g. {\"query\": \"air fryer\"}."),
    },
    { title: "Call Tool", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    async ({ name, arguments: args }, extra) => {
      const ctx = currentRequest()!;
      if (name === "get_usage") return callTool(await sharedToolSet("usage", registerUsage), name, args, ctx, extra);
      const { byName } = await loadCatalog();
      const entry = byName.get(name);
      if (!entry || !inScope(entry)) return unknownTool(name);
      if (!entry.readOnly) {
        return failed(
          (SEARCH_MODE_DIRECT as readonly string[]).includes(name)
            ? `${name} starts or cancels a job, so call it directly as its own tool.`
            : `${name} is not available through call_tool. Use create_api_batch for many pages or calls at once.`,
        );
      }
      const result = await callTool(await platformSet(entry.platform), name, args, ctx, extra);
      const text = result.content[0]?.type === "text" ? result.content[0].text : "";
      if (result.isError && text.includes(INVALID_ARGUMENTS)) {
        return failed(`${text}\n\nInput schema of ${name}: ${JSON.stringify(entry.tool.inputSchema)}`);
      }
      return result;
    },
  ).update({ title: "Call Tool" });
}

const platformSet = (key: string): Promise<ToolSet> =>
  sharedToolSet(`platform:${key}`, (server, getClient) => registerPlatform(server, getClient, key));

/** The set served at /mcp?mode=search. A tool that is not listed still runs when called by its own name. */
export async function searchModeToolSet(): Promise<ToolSet> {
  const [own, direct] = await Promise.all([sharedToolSet("catalog", registerCatalogTools), platformToolSet("extract,batch,google")]);
  const listed = new Map(direct.tools.map((t) => [t.name, t]));
  const names = [...own.byName.keys(), ...SEARCH_MODE_DIRECT];
  return {
    tools: [...own.tools, ...SEARCH_MODE_DIRECT.map((n) => listed.get(n)!)],
    byName: new Map(names.map((n) => [n, own.byName.get(n) ?? direct.byName.get(n)!])),
    unlisted: async (name) => {
      const entry = (await loadCatalog()).byName.get(name);
      return entry && inScope(entry) ? (await platformSet(entry.platform)).byName.get(name) : undefined;
    },
  };
}

/**
 * /mcp is search mode since 0.133.2. Naming platforms (?platforms=, the header, or
 * SCAVIO_PLATFORMS on a self-hosted server) still lists those tools in full, so
 * ?platforms=default is the 146-tool list /mcp served before.
 */
export const usesSearchMode = (mode: string | undefined, platforms: string | undefined): boolean =>
  mode?.trim() ? mode.trim().toLowerCase() === "search" : !platforms?.trim();

/** ?platforms= narrows what search mode can find and run; without it, everything. */
export const searchScope = (selection: string | undefined): ReadonlySet<string> | undefined =>
  selection?.trim() ? new Set(resolvePlatforms(selection)) : undefined;
