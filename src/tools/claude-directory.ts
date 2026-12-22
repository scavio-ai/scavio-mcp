/**
 * The tool profile served at /claude, the endpoint the Claude Code plugin in
 * the Claude directory (scavio-ai/scavio-plugins) connects to.
 *
 * The directory's automatic policy check refused plugin 0.3.0 (2026-11-23) on
 * three findings: anti-bot evasion offered as a feature, a vendor backend that
 * scrapes named platforms as the main purpose, and text telling Claude how to
 * get past a site's defences. This profile answers all three with a fixed,
 * narrow tool set: reading public pages and sites only.
 *  - no platform tools at all, Google included: plugin 0.4.0 (search_google +
 *    google_news) was still refused as "vendor backend scrapes a named
 *    platform" (2026-11-29), so no named platform's content is the product;
 *  - extract, map, crawl and batch take mode 'normal' or 'advanced' only; the
 *    'ultra' tier and every "escalate when blocked" instruction are not served;
 *  - descriptions, inputs, result minimization and the 402 text are the ones
 *    reviewed for /chatgpt (chatgpt-app.ts), with a Claude reconnect message.
 *
 * Add a tool here only as its own plugin version, so a refusal names it.
 * Everything here applies to /claude only. /mcp and the REST API are unchanged.
 */
import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { applyFixedProfile, notAuthorizedFor, type CoreTool } from "./chatgpt-app.js";

/** The platform registrars the profile draws from (keys of PLATFORMS in index.ts). */
export const CLAUDE_PLATFORMS = ["extract", "company"] as const;

/**
 * The reviewed minimal set: page reading, company lookup and usage. Served by
 * hosts on reviewedMinimal (Gemini) and, with search_google, reviewedSearch.
 */
export const MINIMAL_TOOLS = [
  "company_enrich",
  "extract_url",
  "map_website",
  "crawl_website",
  "get_crawl_status",
  "cancel_crawl",
  "batch_extract",
  "get_batch_status",
  "cancel_batch",
  "get_usage",
] as const satisfies readonly CoreTool[];

/**
 * Served at /claude: the minimal set without company_enrich. The connector
 * listing was refused 2026-12-16 with "looks up private people's personal
 * details" among its findings (on the stale Oct 8 tool copy); company_enrich
 * also returns an owner or founder's name next to emails and phones, so it is
 * held back from /claude and goes back only as its own listing version.
 */
export const CLAUDE_TOOLS = MINIMAL_TOOLS.filter((t) => t !== "company_enrich") as readonly CoreTool[];

export const CLAUDE_NOT_AUTHORIZED = notAuthorizedFor("Claude");

/** Registrars for the search set: the minimal ones plus Google (search_google only is kept). */
export const SEARCH_PLATFORMS = ["extract", "company", "google"] as const;

/**
 * The minimal set plus search_google, with the description and inputs OpenAI
 * reviewed for /chatgpt. For hosts whose directory lists web-search tools
 * (Grok Build lists Firecrawl and Exa) but whose agents cap the tool count, so
 * the broad set would be cut. Not served at /claude: Anthropic refused
 * search_google there (see above).
 */
export const SEARCH_TOOLS = ["search_google", ...MINIMAL_TOOLS] as const satisfies readonly CoreTool[];

/** company_enrich without place_id: the Maps tools that produce one are not served here. */
const COMPANY_ENRICH_DESCRIPTION =
  "Find a company's published contact details from its website: emails, phone numbers, social profiles and the contact page, plus the owner or founder's name and title when a page on the site names them, with the page that names them. Takes 10 to 45 seconds.";

export function applyClaudeProfile(
  registered: Map<string, RegisteredTool>,
  app = "Claude",
  keep: readonly CoreTool[] = MINIMAL_TOOLS,
): void {
  applyFixedProfile(registered, new Map(), {
    name: app,
    keep,
    notAuthorized: notAuthorizedFor(app),
    dropUnlisted: true,
  });
  const enrich = registered.get("company_enrich");
  if (enrich) {
    const shape = { ...((enrich.inputSchema as z.ZodObject | undefined)?.shape ?? {}) } as Record<string, z.ZodType>;
    delete shape.place_id;
    shape.url = z.string().min(3).max(2048)
      .describe("The company's own website; a bare domain works. Not a social profile.");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    enrich.update({ description: COMPANY_ENRICH_DESCRIPTION, paramsSchema: shape as any });
  }
}
