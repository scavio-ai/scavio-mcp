import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/etsy/*: 5 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerEtsyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/etsy/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_etsy_product",
    "Full details for one listing: description, price, availability, material, category path, ship-from, all images, buyer-selectable variations, aggregate rating and the first page of reviews, plus the shop. Accepts a listing id or a listing URL. 2 credits.",
    {
      listing: z.string().min(1).max(2048)
        .describe("Etsy listing id or a listing URL containing /listing/<id>/ (any etsy domain)."),
    },
    post("product"),
  );

  server.tool(
    "get_etsy_reviews",
    "A shop's reviews, paginated across all its listings (~14 per page). Each review carries rating, author, date, text, reviewer avatar and the source listing it belongs to. A listing's own first-page reviews ride the product endpoint. 2 credits.",
    {
      shop: z.string().min(1).max(2048)
        .describe("Etsy shop name or a shop URL like https://www.etsy.com/shop/StonehousePotteryOH."),
      page: z.number().int().min(1).optional()
        .describe("Results page, 1-based."),
    },
    post("reviews"),
  );

  server.tool(
    "search_etsy",
    "Search Etsy listings: title, price with discounts, image, shop, the shop's rating and review count (Etsy search cards show the seller rating, not a per-listing one; the listing's own rating is on /etsy/product), ad and free-shipping flags. Paginated by page. 2 credits.",
    {
      query: z.string().min(1).max(500),
      page: z.number().int().min(1).optional()
        .describe("Results page, 1-based."),
      sort: z.enum(["relevance", "lowest_price", "highest_price", "most_recent"]).optional()
        .describe("Result sort order. Defaults to relevance (Etsy's own default). most_recent sorts by newest listings."),
      min_price: z.number().optional()
        .describe("Minimum price filter, in the marketplace currency (USD)."),
      max_price: z.number().optional()
        .describe("Maximum price filter, in the marketplace currency (USD)."),
      free_shipping: z.boolean().optional()
        .describe("Only listings that offer free shipping."),
      on_sale: z.boolean().optional()
        .describe("Only listings currently discounted."),
    },
    post("search"),
  );

  server.tool(
    "get_etsy_shop",
    "A shop's profile and stats: headline, location, logo and banner, year opened, sales and admirer counts, rating, review and listing counts, star-seller flag, announcement, about and sections. Accepts a shop name or a shop URL. 2 credits.",
    {
      shop: z.string().min(1).max(2048)
        .describe("Etsy shop name or a shop URL like https://www.etsy.com/shop/StonehousePotteryOH."),
    },
    post("shop"),
  );

  server.tool(
    "get_etsy_shop_products",
    "A page of a shop's listings, same card shape as search (shop-grid cards carry no per-card rating). Paginated by page. 2 credits.",
    {
      shop: z.string().min(1).max(2048)
        .describe("Etsy shop name or a shop URL like https://www.etsy.com/shop/StonehousePotteryOH."),
      page: z.number().int().min(1).optional()
        .describe("Results page, 1-based."),
      sort: z.enum(["relevance", "lowest_price", "highest_price", "most_recent"]).optional()
        .describe("Result sort order. Defaults to relevance (Etsy's own default). most_recent sorts by newest listings."),
    },
    post("shop/products"),
  );
}
