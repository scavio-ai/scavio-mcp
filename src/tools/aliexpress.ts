import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/aliexpress.ts. 1 credit on every tool. No zod `.default()`: the MCP SDK would
// post a defaulted field on every call. `limit` is a local trim of the returned list and is never sent.

const BILL = "1 credit.";
const SLOW = "Typically responds in 20-60 seconds; allow a client timeout of at least 180 s.";
const SHIP =
  "ship_to changes prices, VAT, delivery estimates and which items appear at all, so send it explicitly.";
const PRODUCT_ROW =
  "pos, product_id (the input of get_aliexpress_product and get_aliexpress_reviews), title, url, image, images, currency, price, price_formatted, original_price, original_price_formatted, discount_percent, tax_rate, sku_id, rating, sold_text, sold, exact_sold, ship_from, free_shipping, delivery {min_days, max_days, date_from, date_to}, tags, sponsored, store_name, company_name";
const LIST = `ship_to, currency, page, page_size, total_results (null when min_price or max_price is set), total_pages, products [{${PRODUCT_ROW}}], products_count, count`;

const productId = () =>
  z.string().min(1)
    .describe("AliExpress product id or product URL. Both id spaces are accepted (canonical 1005..., or the 3256... alias search pages emit), e.g. '1005006677984952'.");
const storeId = () =>
  z.string().min(1)
    .describe("AliExpress store id, or any storefront URL containing /store/<id>, e.g. '1101547016'. get_aliexpress_product returns its seller's store_id when the page shows it.");
const shipTo = () => z.string().length(2).optional()
  .describe("2-letter ISO destination country, default 'US'.");
const currency = () => z.string().length(3).optional()
  .describe("3-letter ISO currency for returned prices, default 'USD'.");
const limit = () => z.number().int().min(1).max(60).optional()
  .describe("Max products returned (default 20). Local trim, same cost.");

const listing = {
  page: z.number().int().min(1).optional().describe("Results page, 1-based (60 items per full page)."),
  sort_by: z.enum(["best_match", "orders", "price_low", "price_high"]).optional()
    .describe("Sort order. Default best_match; orders sorts by units sold."),
  min_price: z.number().optional().describe("Minimum price, in the selected currency."),
  max_price: z.number().optional().describe("Maximum price, in the selected currency."),
  ship_from: z.string().length(2).optional()
    .describe("Only items shipped from this 2-letter country (e.g. 'US' for local warehouses, 'CN'). Omit for all origins."),
  free_shipping: z.boolean().optional().describe("Only items with free shipping."),
  ship_to: shipTo(),
  currency: currency(),
  limit: limit(),
};

export function registerAliexpressTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string, listKey?: string) => async (params: Record<string, unknown>) => {
    const { limit: max, ...body } = params as { limit?: number } & Record<string, unknown>;
    try {
      const data = await getClient().post(`/api/v1/aliexpress/${endpoint}`, body);
      return listKey ? trimResponse(data, { limit: max ?? 20, listKeys: [listKey] }) : trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_aliexpress",
    `Search AliExpress products: prices with discounts, ratings, units sold, delivery estimates, ship-from country and images, plus related search terms. ${SHIP} Returns query, ${LIST}, related_searches. ${BILL}`,
    {
      query: z.string().min(1).max(500).describe("Search terms, e.g. 'usb c hub'."),
      category_id: z.string().min(1).optional().describe("Restrict the search to one AliExpress category id, e.g. '44'."),
      ...listing,
    },
    post("search", "products"),
  );

  server.tool(
    "get_aliexpress_category",
    `Products within an AliExpress category, same product shape and filters as search_aliexpress. Sort by orders for the category's best sellers. ${SHIP} Returns category_id, category_path [{name, url}], ${LIST}. ${BILL}`,
    {
      category_id: z.string().min(1).describe("AliExpress category id (the number in a /category/<id>/... URL), e.g. '44'."),
      ...listing,
    },
    post("category", "products"),
  );

  server.tool(
    "get_aliexpress_reviews",
    `Customer reviews for one AliExpress product: text with English translation, star rating, buyer country, SKU variant, photos and the product's rating breakdown. Up to 50 per call. Returns product_id, page, page_size, filter, total_reviews, total_pages, reviews_pool ('merged_similar_products' when AliExpress pools reviews across sellers of the same item), summary {average_rating, total_ratings, five_star..one_star, five_star_rate..one_star_rate, positive_rate, negative_rate}, impressions [{text, count, emotion}], reviews [{id, rating, text, translation, author, anonymous, country, date, sku, images, thumbnails}], count. ${BILL}`,
    {
      product_id: productId(),
      page: z.number().int().min(1).optional().describe("Reviews page, 1-based."),
      page_size: z.number().int().min(1).max(50).optional().describe("Reviews per page, 1-50. Default 20."),
      filter: z.enum(["all", "image", "local", "additional", "with_personal"]).optional()
        .describe("all (default), image (with photos), local (buyer's country), additional (follow-up reviews), with_personal."),
    },
    post("reviews"),
  );

  server.tool(
    "get_aliexpress_product",
    `Full details for one AliExpress product. Returns product_id, url, title, currency, price, original_price, discount_percent, rating, review_count, seller_name, store_id, store_url, seller_positive_rate, seller_followers, seller_sales, total_sales, variants [{name, selected, options, option_count}] (every SKU variant group), images, image_count, free_shipping, has_specifications. Seller fields are null when the page does not show them. ${BILL} ${SLOW}`,
    {
      product_id: productId(),
      ship_to: shipTo(),
      currency: currency(),
    },
    post("product"),
  );

  server.tool(
    "get_aliexpress_seller",
    `An AliExpress storefront's profile. Returns store_id, store_url, name, positive_feedback_rate, followers, rating, opened, product_count; fields AliExpress does not publish for that store are null (the positive-feedback rate is usually on get_aliexpress_product instead). ${BILL} ${SLOW}`,
    { store_id: storeId() },
    post("seller"),
  );

  server.tool(
    "get_aliexpress_seller_products",
    `An AliExpress seller's catalogue, 30 items per page with total_products reporting the full size: per item the id, title, price, list price, currency, rating, order count and image. Storefronts that publish no catalogue return 404. 1 credit (2 from January 31, 2027). ${SLOW}`,
    {
      store_id: storeId(),
      page: z.number().int().min(1).optional().describe("Catalogue page, 1-based (30 items per page)."),
      limit: z.number().int().min(1).max(30).optional().describe("Max products returned (default 20). Local trim, same cost."),
    },
    post("seller-products", "products"),
  );
}
