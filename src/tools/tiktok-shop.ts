import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
// ApiError is imported here (and nowhere else in tools/) because get_tiktok_shop_product
// has to special-case a 404 before falling through to the shared handler.
import { ApiError } from "../lib/errors.js";
import { trimResponse } from "../lib/trim-response.js";

const REGIONS_FULL = ["US", "GB", "SG", "MY", "PH", "TH", "VN", "ID"] as const;
/** The v2 endpoints do not serve GB. */
const REGIONS = ["US", "SG", "MY", "PH", "TH", "VN", "ID"] as const;

export function registerTiktokShopTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/tiktok-shop/");

  server.tool(
    "search_tiktok_shop",
    "Search TikTok Shop products by keyword (US catalog), up to 30 per page with price, rating, units sold and shop. Pages can repeat a product, so remove duplicates by product_id. 1 credit (2 from January 31, 2027) per page.",
    {
      search: z.string().min(1).max(200).describe("Product keyword, e.g. 'phone case'."),
      cursor: cursor(),
    },
    v2("search"),
  );

  server.tool(
    "get_tiktok_shop_search_suggestions",
    `TikTok Shop keyword autocomplete. 1 credit.`,
    {
      search: z.string().min(1).max(100)
        .describe("Partial keyword, e.g. 'wireless'."),
      region: z.enum(REGIONS_FULL).optional()
        .describe("Region: US (default), GB, SG, MY, PH, TH, VN, ID."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/tiktok-shop/search/suggestions", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_tiktok_shop_product",
    `Get TikTok Shop product detail (no price - use search/category/shop tools for prices). ~44% of search IDs resolve; 404 is normal, don't retry. 1 credit (billed even on 404).`,
    {
      product_id: z.string().regex(/^\d{6,25}$/)
        .describe("Product ID, e.g. '1732293553906094315'."),
      region: z.enum(REGIONS_FULL).optional()
        .describe("Region: US (default), GB, SG, MY, PH, TH, VN, ID."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/tiktok-shop/product", params);
        return trimResponse(data);
      } catch (err) {
        // A 404 means the source site carries no detail data for this product id. It is the
        // expected outcome for roughly 56% of ids that search returns, so it must NOT be
        // surfaced as isError: clients read isError as a tool failure and retry, which is
        // exactly what this endpoint must not do. Genuine failures still go to handleApiError.
        if (err instanceof ApiError && err.status === 404) {
          return {
            content: [{
              type: "text",
              text: JSON.stringify({
                status: "no_detail_data",
                http_status: 404,
                product_id: params.product_id,
                region: params.region ?? "US",
                message: "No detail data exists on the source site for this product id. This is a normal outcome for about 56% of ids returned by search_tiktok_shop, not a failure.",
                retryable: false,
                next_step: "Skip this product. Do not retry and do not change region. For an unresolvable id, get_tiktok_shop_product_reviews often still returns data; exact prices come from search_tiktok_shop, get_tiktok_shop_shop_products or get_tiktok_shop_category_products.",
              }, null, 2),
            }],
          };
        }
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_tiktok_shop_product_reviews",
    "Get TikTok Shop product reviews, 20 per page up to page 5, with text, stars, images, variant bought and verified-purchase flag. Works for most ids, also when get_tiktok_shop_product has no data. 1 credit per page.",
    {
      product_id: z.string().regex(/^\d{6,25}$/).describe("Product id, e.g. '1732293553906094315'."),
      page: z.number().int().min(1).max(5).optional().describe("Page number, 1 to 5: the first 100 reviews can be read."),
      sort: z.enum(["relevant", "recent"]).optional().describe("'relevant' (default) or 'recent'. The two can come back in the same order."),
      rating: z.number().int().min(1).max(5).optional().describe("Only reviews with this star rating."),
      region: z.enum(REGIONS).optional().describe("Marketplace: US (default), SG, MY, PH, TH, VN or ID."),
    },
    v2("product/reviews"),
  );

  server.tool(
    "get_tiktok_shop_categories",
    "Get the TikTok Shop category tree: about 240 categories with id, name and level. Category ids work with get_tiktok_shop_category_products. 1 credit.",
    {},
    v2("categories", { dropKeys: ["image"] }),
  );

  server.tool(
    "get_tiktok_shop_category_products",
    "List TikTok Shop products in a category (US), about 15 to 20 per page, with price. 1 credit per page.",
    {
      category_id: z.string().regex(/^\d{4,20}$/).describe("Category id from get_tiktok_shop_categories; any level works."),
      cursor: cursor(),
    },
    v2("category/products"),
  );

  server.tool(
    "get_tiktok_shop_shop_products",
    "List a TikTok Shop seller's products with price, 30 per page and up to 90 in total. 1 credit per page.",
    {
      shop_id: z.string().regex(/^\d{6,25}$/).describe("Shop (seller) id."),
      cursor: cursor(),
      region: z.enum(REGIONS).optional().describe("Marketplace: US (default), SG, MY, PH, TH, VN or ID."),
    },
    v2("shop/products"),
  );

  server.tool(
    "resolve_tiktok_shop_url",
    "Resolve a TikTok Shop product page, store page or short link to a product_id or shop_id. Product share links (affiliate-*.tiktok.com) do not work. 1 credit.",
    {
      url: z.string().url().max(2000).describe("TikTok Shop page URL or short link."),
    },
    v2("resolve"),
  );
}
