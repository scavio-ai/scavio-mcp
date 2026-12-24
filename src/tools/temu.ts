import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/temu.ts: 2 endpoints, US store. The backend, not zod, checks that a product comes
// as url or product_id. No zod `.default()`: the MCP SDK would post it on every call.

export function registerTemuTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/temu/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_temu",
    "Search Temu's US store: title, price in USD, original price, discount, rating, review count, units sold as shown by Temu, product and shop id, image and link. Usually 10 to 20 products, 40 at most. There is no second page and no price filter. price is the headline price; a variant can cost more. sold_text is what Temu shows, sold_count a number read from it. 5 credits. Nothing found, refused inputs and failed calls are free. Usually 17 to 75 s; allow 100 s.",
    {
      query: z.string().min(1).max(200)
        .describe("Search words, in English."),
      sort_by: z.enum(["relevance", "popular", "newest", "price_asc", "price_desc"]).optional()
        .describe("Sort order. Defaults to relevance."),
    },
    post("search")
  );

  server.tool(
    "get_temu_product",
    "One product on Temu's US store by link or id: price in USD, original price, discount, brand, categories, images, videos, specifications, every variant with its own price and stock, rating, review count, units sold as shown by Temu, and the shop with its rating, followers and sales. price is the headline price Temu shows, and a variant can cost more. No review texts. Send url or product_id. 8 credits. Nothing found, refused inputs and failed calls are free. Usually 5 to 25 s; allow 100 s.",
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Temu product link, with goods_id or ending in -g-<id>.html. Short links are not read."),
      product_id: z.string().min(1).max(20).optional()
        .describe("Instead of url: product_id from search_temu."),
    },
    post("product")
  );
}
