import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/jbhifi.ts: JB Hi-Fi (jbhifi.com.au, AUD, country au; jbhifi.co.nz, NZD, country
// nz). 1 credit a call; get_jbhifi_store_stock with a postcode and get_jbhifi_reviews by sku alone 2. Rules the
// backend enforces and zod here does not: product, store-stock and reviews take handle, sku or url; store-stock takes
// store_id or postcode; deals takes deal or collection. SKUs and store ids differ per market. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call. Prices, was / strike / recommended prices and promotions are
// returned as shown by JB Hi-Fi; Scavio computes no saving.

export function registerJbhifiTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/jbhifi/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_jbhifi",
    "Search the products of JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. Paging (pages 1-8, 36, 72 or 100 a page), eight sorts and the listing's own facet filters (brand, filters). Returns query, page, page_size, sort, filters_applied, total, total_pages, has_more, count, items [{position, sku, handle, url, title, brand, model_number, ean, price, price_excluding_gst, was_price, price_after_cashback, cashback_amount, currency, labels (JB Hi-Fi's tags, verbatim), promotion_ends_at, availability {overall_status, statement, delivery_status, click_and_collect_status, in_store_status, can_buy_online ...}, in_stock_store_count, marketplace, seller, rating, review_count, category, image, key_features, variants}], facets {name: [{value, count}]}, price_range, redirected_to, market, notes. Prices are as JB Hi-Fi shows them, GST included; was_price is the struck-through price as shown by JB Hi-Fi and is null when the page shows none (no saving is computed). A slow page: allow a 180 s client timeout. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Not offered: unit counts per store (JB Hi-Fi shows none), questions and answers, member (Perks) prices.",
    {
      query: z.string().min(1).max(150)
        .describe("Keywords (required). Example: airpods."),
      page: z.number().int().min(1).max(8).optional()
        .describe("Page, 1-8 (default 1)."),
      page_size: z.union([z.literal(36), z.literal(72), z.literal(100)]).optional()
        .describe("36 (default), 72 or 100 products a page."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "oldest", "name_asc", "name_desc", "rating_desc"]).optional()
        .describe("relevance (default), price_asc, price_desc, newest, oldest, name_asc, name_desc, rating_desc."),
      brand: z.string().max(100).optional()
        .describe("Products of this brand (facets.Brand[].value). Example: SONY."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional()
        .describe("Facet filters as the listing's facets name them: { name: value or [values] } (e.g. Category, \"Sold by\", \"Screen Size (Inches)\"). Example: {\"Category\": \"Gaming monitors\"}."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("search"),
  );

  server.tool(
    "get_jbhifi_product",
    "One product of JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. By handle, SKU or link: sku, handle, url, name, brand, model_number, ean, condition, price, price_excluding_gst, was_price, price_after_cashback, cashback_amount, currency, on_promotion, labels, promotion {name, label, starts_at, ends_at}, offers [{type, sub_type, label, heading, starts_at, ends_at}] (special and bonus offers as listed), bonus_skus, availability {overall_status, statement, delivery_status, click_and_collect_status, in_store_status, can_buy_online, can_pre_order ...}, limit_per_order, release_date, stores {in_stock_count, on_display_count, in_stock_by_state, in_stock_store_ids, on_display_store_ids}, rating, review_count, marketplace, seller, marketplace_seller, key_features, specs [{name, value}], category, images, variants [{sku, options, price, handle, url}], market, notes. Prices are as JB Hi-Fi shows them, GST included; was_price is the struck-through price as shown by JB Hi-Fi and is null when the page shows none (no saving is computed). An unknown product is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      handle: z.string().max(255).optional()
        .describe("A product handle (items[].handle; the end of a product link). Send handle, sku or url. Example: apple-airpods-5."),
      sku: z.union([z.string().max(12), z.number().int()]).optional()
        .describe("A JB Hi-Fi SKU (items[].sku) of the market in country. Example: 640446."),
      url: z.string().min(10).max(2000).optional()
        .describe("A jbhifi.com.au or jbhifi.co.nz product link (sets country)."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("product"),
  );

  server.tool(
    "get_jbhifi_store_stock",
    "One product at JB Hi-Fi stores, from JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. By store ids (up to 20) or the stores nearest a postcode: per store store_id, name, type, suburb, state, postcode, distance_km, in_stock, on_display (JB Hi-Fi's per-store flags; no unit counts). Returns sku, handle, name, url, price, was_price, currency, availability (national delivery, store pickup, in store), marketplace, in_stock_count, on_display_count, postcode, center, count, in_stock_here, stores, market, notes. A Marketplace item has no store availability (flags null). By store_id 1 credit; by postcode 2 (the product page and the store finder). An unknown product is a charged 404. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      handle: z.string().max(255).optional()
        .describe("A product handle (items[].handle; the end of a product link). Send handle, sku or url. Example: apple-airpods-5."),
      sku: z.union([z.string().max(12), z.number().int()]).optional()
        .describe("A JB Hi-Fi SKU (items[].sku) of the market in country. Example: 640446."),
      url: z.string().min(10).max(2000).optional()
        .describe("A jbhifi.com.au or jbhifi.co.nz product link (sets country)."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
      store_id: z.union([z.array(z.union([z.string().max(6), z.number().int()])).min(1).max(20), z.string().max(140), z.number().int()]).optional()
        .describe("1-20 JB Hi-Fi store ids (stores[].store_id) of the market: a list, a number or comma-separated. Send store_id or postcode. Example: [99, 2]."),
      postcode: z.union([z.string().max(4), z.number().int()]).optional()
        .describe("A 4-digit postcode: the stores nearest it. Example: 3000."),
      limit: z.number().int().min(1).max(50).optional()
        .describe("With postcode: stores to return, 1-50 (default 10)."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_jbhifi_stores",
    "JB Hi-Fi stores of one country (JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English.), nearest a postcode or all, filtered by state or type: store_id, name, type (Store, Home, Warehouse), address, phone, latitude, longitude, distance_km, time_zone, hours, hours_this_week, hours_changes (public holidays and special hours), click_and_collect, in_store_pickup, delivery, region_type, categories_ranged. Returns postcode, center, filters_applied, total_stores, matched, count, stores, market, notes. A slow page: allow a 180 s client timeout. An unknown postcode is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      postcode: z.union([z.string().max(4), z.number().int()]).optional()
        .describe("A 4-digit postcode: stores sorted nearest it, with distance_km. Without it, every store of the market. Example: 2000."),
      state: z.string().max(40).optional()
        .describe("Australia: ACT, NSW, NT, QLD, SA, TAS, VIC or WA. New Zealand: North Island or South Island."),
      type: z.enum(["store", "home", "warehouse"]).optional()
        .describe("store, home (JB Hi-Fi Home) or warehouse."),
      limit: z.number().int().min(1).max(300).optional()
        .describe("Stores to return, 1-300 (default 20 near a postcode, else all)."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("stores"),
  );

  server.tool(
    "get_jbhifi_category",
    "One collection (category) of JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. By collection path from categories or link. Paging (pages 1-8, 36, 72 or 100 a page), eight sorts and the listing's own facet filters (brand, filters). Returns category, url, page, page_size, sort, filters_applied, total, total_pages, has_more, count, items [{position, sku, handle, url, title, brand, model_number, ean, price, price_excluding_gst, was_price, price_after_cashback, cashback_amount, currency, labels (JB Hi-Fi's tags, verbatim), promotion_ends_at, availability {overall_status, statement, delivery_status, click_and_collect_status, in_store_status, can_buy_online ...}, in_stock_store_count, marketplace, seller, rating, review_count, category, image, key_features, variants}], facets {name: [{value, count}]}, price_range, redirected_to, market, notes. Prices are as JB Hi-Fi shows them, GST included; was_price is the struck-through price as shown by JB Hi-Fi and is null when the page shows none (no saving is computed). A slow page: allow a 180 s client timeout. An unknown collection is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      category: z.string().min(1).max(400)
        .describe("A collection path from categories (menus[].collection) or a JB Hi-Fi collection link. Example: /collections/headphones-speakers-audio/over-ear-wireless-headphones."),
      page: z.number().int().min(1).max(8).optional()
        .describe("Page, 1-8 (default 1)."),
      page_size: z.union([z.literal(36), z.literal(72), z.literal(100)]).optional()
        .describe("36 (default), 72 or 100 products a page."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "oldest", "name_asc", "name_desc", "rating_desc"]).optional()
        .describe("relevance (default), price_asc, price_desc, newest, oldest, name_asc, name_desc, rating_desc."),
      brand: z.string().max(100).optional()
        .describe("Products of this brand (facets.Brand[].value). Example: SONY."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional()
        .describe("Facet filters as the listing's facets name them: { name: value or [values] } (e.g. Category, \"Sold by\", \"Screen Size (Inches)\"). Example: {\"Category\": \"Gaming monitors\"}."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("category"),
  );

  server.tool(
    "get_jbhifi_brand",
    "One brand's products on JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. The brand inside a collection (category), or the products listed for the brand name, with the listing's Brand filter. Returns brand, category, page, page_size, sort, filters_applied, total, total_pages, has_more, count, items [{position, sku, handle, url, title, brand, model_number, ean, price, price_excluding_gst, was_price, price_after_cashback, cashback_amount, currency, labels (JB Hi-Fi's tags, verbatim), promotion_ends_at, availability {overall_status, statement, delivery_status, click_and_collect_status, in_store_status, can_buy_online ...}, in_stock_store_count, marketplace, seller, rating, review_count, category, image, key_features, variants}], facets {name: [{value, count}]}, price_range, redirected_to, market, notes. Prices are as JB Hi-Fi shows them, GST included; was_price is the struck-through price as shown by JB Hi-Fi and is null when the page shows none (no saving is computed). A slow page: allow a 180 s client timeout. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      brand: z.string().min(1).max(100)
        .describe("A brand as the facets write it (facets.Brand[].value). Example: SONY."),
      category: z.string().max(400).optional()
        .describe("A collection path: the brand inside it. Example: /collections/tvs."),
      page: z.number().int().min(1).max(8).optional()
        .describe("Page, 1-8 (default 1)."),
      page_size: z.union([z.literal(36), z.literal(72), z.literal(100)]).optional()
        .describe("36 (default), 72 or 100 products a page."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "oldest", "name_asc", "name_desc", "rating_desc"]).optional()
        .describe("relevance (default), price_asc, price_desc, newest, oldest, name_asc, name_desc, rating_desc."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional()
        .describe("Facet filters as the listing's facets name them: { name: value or [values] } (e.g. Category, \"Sold by\", \"Screen Size (Inches)\"). Example: {\"Category\": \"Gaming monitors\"}."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("brand"),
  );

  server.tool(
    "get_jbhifi_deals",
    "JB Hi-Fi's deal collections on JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. deal on_sale, hottest or clearance, or any deals collection path. Paging (pages 1-8, 36, 72 or 100 a page), eight sorts and the listing's own facet filters (brand, filters). Returns deal, collection, url, page, page_size, sort, filters_applied, total, total_pages, has_more, count, items [{position, sku, handle, url, title, brand, model_number, ean, price, price_excluding_gst, was_price, price_after_cashback, cashback_amount, currency, labels (JB Hi-Fi's tags, verbatim), promotion_ends_at, availability {overall_status, statement, delivery_status, click_and_collect_status, in_store_status, can_buy_online ...}, in_stock_store_count, marketplace, seller, rating, review_count, category, image, key_features, variants}], facets {name: [{value, count}]}, price_range, redirected_to, market, notes. Prices are as JB Hi-Fi shows them, GST included; was_price is the struck-through price as shown by JB Hi-Fi and is null when the page shows none (no saving is computed). A slow page: allow a 180 s client timeout. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      deal: z.enum(["on_sale", "hottest", "clearance"]).optional()
        .describe("on_sale (default), hottest or clearance. Send deal or collection."),
      collection: z.string().max(400).optional()
        .describe("Any deals or clearance collection path from categories. Example: /collections/hot-deals-on-tvs."),
      page: z.number().int().min(1).max(8).optional()
        .describe("Page, 1-8 (default 1)."),
      page_size: z.union([z.literal(36), z.literal(72), z.literal(100)]).optional()
        .describe("36 (default), 72 or 100 products a page."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "oldest", "name_asc", "name_desc", "rating_desc"]).optional()
        .describe("relevance (default), price_asc, price_desc, newest, oldest, name_asc, name_desc, rating_desc."),
      brand: z.string().max(100).optional()
        .describe("Products of this brand (facets.Brand[].value). Example: SONY."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional()
        .describe("Facet filters as the listing's facets name them: { name: value or [values] } (e.g. Category, \"Sold by\", \"Screen Size (Inches)\"). Example: {\"Category\": \"Gaming monitors\"}."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("deals"),
  );

  server.tool(
    "get_jbhifi_categories",
    "The site menu of JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. Returns count, total, collections, menus [{name, url, collection, children [...]}], market, notes. collection paths are what category, brand and deals take. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("categories"),
  );

  server.tool(
    "get_jbhifi_catalogues",
    "The current catalogues JB Hi-Fi lists on JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. Returns count, catalogues [{title, dates, viewer_url, cover_image}], page_url, market, notes. A slow page: allow a 180 s client timeout. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("catalogues"),
  );

  server.tool(
    "get_jbhifi_suggestions",
    "What the JB Hi-Fi search box suggests for text typed, on JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. Returns query, count, queries [{text}], products [{title, handle, url, brand, type, price, currency, available, image}], collections [{title, collection, url}], market, notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      query: z.string().min(2).max(60)
        .describe("The text typed so far (2-60 characters). A SKU finds its product. Example: ps5."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_jbhifi_reviews",
    "Customer reviews of one product on JB Hi-Fi (jbhifi.com.au and jbhifi.co.nz, the Australian and New Zealand consumer electronics retailer). Scavio fetches the public JB Hi-Fi page on request. country au (AUD, default) or nz (NZD), English. Most relevant order; page 1 holds 8, each further page up to 30 (pages 1-5). Returns sku, handle, name, url, page, total, total_pages, has_more, count, reviews [{id, rating, title, text, submitted_at, recommended, pros, cons, helpful_votes, unhelpful_votes, photo_count, video_count, secondary_ratings, badges, syndicated, product_sku, product_name, retailer_responses}], rating, rating_count, recommended_count, not_recommended_count, rating_distribution, market, notes. No reviewer names, ids or locations. A slow page: allow a 180 s client timeout. An unknown product is a charged 404. 1 credit (by SKU 2). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      handle: z.string().max(255).optional()
        .describe("A product handle (items[].handle; the end of a product link). Send handle, sku or url. Example: apple-airpods-5."),
      sku: z.union([z.string().max(12), z.number().int()]).optional()
        .describe("A JB Hi-Fi SKU (items[].sku) of the market in country. Example: 640446."),
      url: z.string().min(10).max(2000).optional()
        .describe("A jbhifi.com.au or jbhifi.co.nz product link (sets country)."),
      country: z.enum(["au", "nz"]).optional()
        .describe("au (jbhifi.com.au, AUD, default) or nz (jbhifi.co.nz, NZD). A JB Hi-Fi link sets it. SKUs and store ids differ between the two."),
      page: z.number().int().min(1).max(5).optional()
        .describe("Page, 1-5 (default 1): page 1 holds 8 reviews, each further page up to 30."),
    },
    post("reviews"),
  );
}
