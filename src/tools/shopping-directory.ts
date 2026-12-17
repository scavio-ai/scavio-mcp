/**
 * The shopping tool profile: product search, product detail, prices, store
 * stock and store locations at major US retailers plus Google Shopping, all
 * read-only. First served at /muse (Meta Muse Connector Platform).
 *
 * Why a third set instead of reviewedBroad or reviewedMinimal (Muse guidelines
 * and policies read 2026-12-17, platform.muse.ai/docs + /policies):
 *  - "a wrapper around public pages ... is not enough": Muse has its own
 *    browser, so extract/map/crawl (the minimal set) do not qualify; read-only
 *    data qualifies when "the information is the outcome, such as ... live
 *    inventory analysis";
 *  - no data about people's friends or followers on Meta, no identifying people
 *    by name search, no profile building: no social, people or contact tools;
 *  - every tool is reviewed one by one, so the set is a short allowlist.
 *
 * An allowlist, not a filter on the broad set: a tool added to /chatgpt or to a
 * retailer's registrar never reaches this profile without being named here.
 * Change SHOPPING_TOOLS only as a new listing version.
 */
import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { applyFixedProfile, applyShared, notAuthorizedFor } from "./chatgpt-app.js";

/** The registrars the profile draws from (keys of PLATFORMS in index.ts). */
export const SHOPPING_CORE_PLATFORMS = ["google"] as const;
export const SHOPPING_RETAIL_PLATFORMS = ["amazon", "walmart", "target", "costco", "homedepot", "lowes", "bestbuy"] as const;

/** Core tools kept with the wording reviewed for /chatgpt. */
export const SHOPPING_CORE_TOOLS = ["google_shopping", "get_usage"] as const;

/** Every other exposed tool, with its shared description, pricing clauses removed. */
export const SHOPPING_SHARED_TOOLS = [
  "google_shopping_product",
  "google_shopping_stores",
  "search_amazon",
  "get_amazon_product",
  "get_amazon_offers",
  "search_walmart",
  "get_walmart_product",
  "get_walmart_offers",
  "get_walmart_stores",
  "search_target_products",
  "get_target_product",
  "get_target_availability",
  "search_costco",
  "get_costco_product",
  "get_costco_prices",
  "get_costco_availability",
  "get_costco_warehouses",
  "search_home_depot",
  "get_home_depot_product",
  "get_home_depot_stock",
  "get_home_depot_stores",
  "search_lowes",
  "get_lowes_product",
  "get_lowes_stores",
  "search_bestbuy",
  "get_bestbuy_product",
  "get_bestbuy_prices",
  "get_bestbuy_availability",
  "get_bestbuy_stores",
] as const;

export const SHOPPING_TOOLS = [...SHOPPING_CORE_TOOLS, ...SHOPPING_SHARED_TOOLS] as const;

/**
 * Shared descriptions that point at tools this profile does not serve (reviews,
 * categories, shipping). Each pair replaces that text in the tool description or
 * any of its input descriptions; test/hosts.test.ts fails if a reference is left.
 */
const TEXT_FIXES: Record<string, [string, string][]> = {
  get_walmart_product: [["No reviews (use get_walmart_reviews) or offers (use get_walmart_offers).", "For other sellers' offers use get_walmart_offers."]],
  search_home_depot: [["a category id from get_home_depot_categories", "a Home Depot category id"]],
  get_home_depot_product: [["us: only 10-review preview; use get_home_depot_reviews for full reviews.", "us: includes a 10-review preview."]],
  get_home_depot_stores: [["use the store number with get_home_depot_availability and get_home_depot_shipping.", "use the store number with get_home_depot_stock."]],
  search_bestbuy: [["get_bestbuy_product, get_bestbuy_reviews, get_bestbuy_availability or get_bestbuy_prices", "get_bestbuy_product, get_bestbuy_availability or get_bestbuy_prices"]],
  get_bestbuy_product: [["rating and review_count are null for ca (use get_bestbuy_reviews).", "rating and review_count are null for ca."]],
};

type Schema = { description?: string; describe(d: string): Schema };

function fixText(tool: RegisteredTool, fixes: [string, string][]): void {
  const apply = (s: string) => fixes.reduce((acc, [from, to]) => acc.split(from).join(to), s);
  const shape = { ...((tool.inputSchema as unknown as { shape?: Record<string, Schema> } | undefined)?.shape ?? {}) };
  for (const [param, schema] of Object.entries(shape)) {
    if (schema.description) shape[param] = schema.describe(apply(schema.description));
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tool.update({ description: apply(tool.description ?? ""), paramsSchema: shape as any });
}

/**
 * `core` holds what the core registrars + get_usage registered, `retail` what
 * the retail registrars did. Keeps exactly SHOPPING_TOOLS and removes the rest.
 */
export function applyShoppingProfile(
  core: Map<string, RegisteredTool>,
  retail: Map<string, RegisteredTool>,
  app: string,
): void {
  const notAuthorized = notAuthorizedFor(app);
  const shared = new Set<string>(SHOPPING_SHARED_TOOLS);
  const pool = new Map<string, RegisteredTool>(retail);
  // google_shopping_product / _stores come from the core google registrar.
  for (const name of SHOPPING_SHARED_TOOLS) {
    const tool = core.get(name);
    if (tool) {
      pool.set(name, tool);
      core.delete(name);
    }
  }
  for (const [name, tool] of pool) {
    if (!shared.has(name)) {
      tool.remove();
      continue;
    }
    applyShared(name, tool, notAuthorized);
    if (TEXT_FIXES[name]) fixText(tool, TEXT_FIXES[name]);
  }
  applyFixedProfile(core, new Map(), { name: app, keep: SHOPPING_CORE_TOOLS, notAuthorized, dropUnlisted: true });
  const missing = SHOPPING_SHARED_TOOLS.filter((n) => !pool.has(n));
  if (missing.length) throw new Error(`[scavio-mcp] ${app} shopping profile: tools not registered: ${missing.join(", ")}`);
}
