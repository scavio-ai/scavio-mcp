import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/shopee.ts: 8 endpoints over 8 stores. The backend, not zod, checks that a product
// comes as url or as shop_id + item_id + country. No zod `.default()`: the MCP SDK would post it on every call.

export function registerShopeeTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/shopee/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_shopee",
    "Search one Shopee store: up to 100 products with title, price, currency, shop and item id, image, link and, where Shopee shows them, original price, discount, rating, units sold and location. There is no second page. Shopee sometimes answers a busy search with no products; note then says so, so send it again before telling the user there is no match. 10 credits per 20 products returned. Nothing found, refused inputs and failed calls are free. Usually 7 to 30 s; allow 100 s.",
    {
      query: z.string().min(1).max(200)
        .describe("Search words. The store's own language finds the most."),
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw", "br"])
        .describe("Shopee store."),
      sort_by: z.enum(["relevance", "popular", "newest", "price_asc", "price_desc"]).optional()
        .describe("Sort order. Defaults to relevance."),
      min_price: z.number().min(0).optional()
        .describe("Lowest price, in the store's currency."),
      max_price: z.number().min(0).optional()
        .describe("Highest price, in the store's currency."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("Most products to return, 1 to 100. Defaults to 20."),
    },
    post("search")
  );

  server.tool(
    "get_shopee_product",
    "One Shopee product by link or ids: title, description, price, currency, rating, review count, image, shop and variants. Shopee hides the price of some products; price is then null. Not available for Taiwan: use the specs there. Send url, or shop_id, item_id and country. 3 credits. Nothing found, refused inputs and failed calls are free. Usually 5 to 60 s; allow 100 s.",
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Shopee product link, ending in i.<shop id>.<item id> or /product/<shop id>/<item id>. Short links are not read."),
      shop_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with item_id and country."),
      item_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with shop_id and country."),
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "br"]).optional()
        .describe("Shopee store. Needed only without url."),
    },
    post("product")
  );

  server.tool(
    "get_shopee_product_specs",
    "What a Shopee product is, by link or ids: description, brand, category path, every image, variations and SKUs with stock yes or no, attributes, where it ships from, and the shop profile. No price. Send url, or shop_id, item_id and country. 1 credit. Nothing found, refused inputs and failed calls are free. Usually 3 to 25 s; allow 100 s.",
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Shopee product link, ending in i.<shop id>.<item id> or /product/<shop id>/<item id>. Short links are not read."),
      shop_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with item_id and country."),
      item_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with shop_id and country."),
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw", "br"]).optional()
        .describe("Shopee store. Needed only without url."),
    },
    post("product/specs")
  );

  server.tool(
    "get_shopee_reviews",
    "Reviews of one Shopee product, 20 per page: stars, text, date, variant bought, photos and video, seller reply, and separate ratings for quality, service and delivery. Not available for Indonesia. Send url, or shop_id, item_id and country. 20 credits per page. Nothing found, refused inputs and failed calls are free. Usually 5 to 30 s; allow 100 s.",
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Shopee product link, ending in i.<shop id>.<item id> or /product/<shop id>/<item id>. Short links are not read."),
      shop_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with item_id and country."),
      item_id: z.string().min(1).max(20).optional()
        .describe("Instead of url, with shop_id and country."),
      country: z.enum(["sg", "my", "ph", "th", "vn", "tw", "br"]).optional()
        .describe("Shopee store. Needed only without url."),
      rating: z.number().int().min(1).max(5).optional()
        .describe("Only reviews with this star rating."),
      with_media: z.boolean().optional()
        .describe("Only reviews with photos or video. Not together with rating."),
      page_token: z.string().min(1).max(4000).optional()
        .describe("next_page_token from the last response, with the same parameters."),
    },
    post("reviews")
  );

  server.tool(
    "get_shopee_shop",
    "One Shopee shop: rating with good, neutral and bad counts, followers, number of products, response rate and time, cancellation rate, official shop or not, opening date and last active time. 1 credit. Nothing found, refused inputs and failed calls are free. Usually 2 to 11 s; allow 100 s.",
    {
      shop: z.string().min(1).max(500)
        .describe("Shop username, numeric shop id, or shop link."),
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw", "br"]).optional()
        .describe("Shopee store. Not needed when shop is a link."),
    },
    post("shop")
  );

  server.tool(
    "get_shopee_categories",
    "The category tree of one Shopee store in its own language, about 250 to 400 categories with id, level and parent. 1 credit. Nothing found, refused inputs and failed calls are free. Usually 2 to 4 s; allow 100 s.",
    {
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw", "br"])
        .describe("Shopee store."),
    },
    post("categories")
  );

  server.tool(
    "get_shopee_trending_searches",
    "What people search for now on one Shopee store, 10 to 35 keywords in Shopee's order. Not available for Brazil. 1 credit. Nothing found, refused inputs and failed calls are free. Usually 2 to 3 s; allow 100 s.",
    {
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw"])
        .describe("Shopee store."),
    },
    post("trending")
  );

  server.tool(
    "get_shopee_search_suggestions",
    "The suggestions Shopee shows while someone types a search, in its order. 1 credit. Nothing found, refused inputs and failed calls are free. Usually 2 to 3 s; allow 100 s.",
    {
      query: z.string().min(1).max(200)
        .describe("The words typed so far, in the store's own language."),
      country: z.enum(["sg", "my", "ph", "id", "th", "vn", "tw", "br"])
        .describe("Shopee store."),
    },
    post("suggestions")
  );
}
