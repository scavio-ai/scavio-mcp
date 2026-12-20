import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/ads/*: 3 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerAdsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/ads/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "resolve_ad_advertisers",
    "Resolve a brand name to its candidate advertiser ids on each platform, ranked by hard signals (Meta page likes, Google ad volume, LinkedIn frequency) rather than the name, each with a confidence flag. Use it to see who a brand maps to and to pin the exact advertiser id into /api/v1/ads/dossier. Returns ids only, no ads. 9 credits.",
    {
      brand: z.string().min(1).max(200)
        .describe("Brand to resolve to advertiser ids."),
      platforms: z.array(z.enum(["meta", "tiktok", "linkedin", "google"])).min(1).optional()
        .describe("Which ad libraries to query. Defaults to all four. Each platform that answers is billed its own rate (meta 1, tiktok 1, google 1-2, linkedin 6); platforms that error are not billed."),
      country: z.string().min(2).max(2).optional()
        .describe("ISO2 country: Meta ad-library locale, LinkedIn country filter, Google region. Defaults to US."),
    },
    post("advertisers"),
  );

  server.tool(
    "get_ads_dossier",
    "One call, one brand: the ads run BY this advertiser across Meta, TikTok, LinkedIn and Google. Results are scoped to the advertiser whose name matches the brand, so unrelated advertisers that merely mention it in ad copy are excluded (Google resolves the brand to its advertiser directly). Includes a cross-platform summary -- which platforms are active, total ad count, per-platform counts and the run-date span. Same normalized ad schema as search. 11 credits.",
    {
      brand: z.string().min(1).max(200)
        .describe("Brand to profile across every ad library."),
      platforms: z.array(z.enum(["meta", "tiktok", "linkedin", "google"])).min(1).optional()
        .describe("Which ad libraries to query. Defaults to all four. Each platform that answers is billed its own rate (meta 1, tiktok 1, google 1-2, linkedin 6); platforms that error are not billed."),
      country: z.string().min(2).max(2).optional()
        .describe("ISO2 country: Meta ad-library locale, LinkedIn country filter, Google region. Defaults to US."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("Max ads kept per platform in the merged result (default 30, max 100)."),
      meta_page_id: z.string().optional()
        .describe("Pin Meta to this Facebook Page id, skipping name resolution. Get it from /api/v1/ads/advertisers."),
      linkedin_company_id: z.string().optional()
        .describe("Pin LinkedIn to this company id, skipping name resolution."),
      google_advertiser_id: z.string().min(2).max(64).optional()
        .describe("Pin Google to this advertiser id, skipping name resolution."),
    },
    post("dossier"),
  );

  server.tool(
    "search_ads",
    "Keyword/content search across the Meta, TikTok, LinkedIn and Google ad libraries in one call: returns every ad that MENTIONS the term, from any advertiser, in one normalized schema (advertiser, creative, landing page, run dates, placements, regions, metrics). Use this for topic/competitive monitoring. To get the ads run BY a specific brand, use /api/v1/ads/dossier. Fail-soft -- each platform reports its own status, and only platforms that answered are billed. 10 credits.",
    {
      query: z.string().min(1).max(200)
        .describe("Keyword or brand to search across the ad libraries."),
      platforms: z.array(z.enum(["meta", "tiktok", "linkedin", "google"])).min(1).optional()
        .describe("Which ad libraries to query. Defaults to all four. Each platform that answers is billed its own rate (meta 1, tiktok 1, google 1-2, linkedin 6); platforms that error are not billed."),
      country: z.string().min(2).max(2).optional()
        .describe("ISO2 country: Meta ad-library locale, LinkedIn country filter, Google region. Defaults to US."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("Max ads kept per platform in the merged result (default 30, max 100)."),
    },
    post("search"),
  );
}
