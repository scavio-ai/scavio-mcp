import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/scheels.ts: Scheels (scheels.com, one US store), US only, USD. 1 credit per tool.
// Rules the backend enforces and zod here does not: category needs exactly one of slug or url (brand only with slug);
// product and reviews need one of product_id, sku or url; store_stock needs product_id, sku or url, several SKUs only
// with product_id or url, max_stores only with zip; zip must be a known US ZIP code. Search, category and brand offer
// only the first 24 items of a grid (the site loads more as the shopper scrolls), so page is not exposed here; the
// only grid refinements are the four sorts and on_sale (no facet filters). No zod `.default()`: the MCP SDK would post
// a defaulted field on every call.

const SORTS = ["most_popular", "newest", "price_asc", "price_desc"] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Scheels (scheels.com, one US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES = "Prices are as shown by Scheels; Scavio computes no saving.";
const ITEM =
  "product_id, sku, name, brand, url, min_price, max_price, min_regular_price, max_regular_price, on_sale, promotional_sale, rating, review_count, category, badge, colors, variants [{sku, color, in_stock, on_sale}]";
const GRID = `sort, on_sale, page (always 1), page_size (24), total, has_more, count, items [{${ITEM}}], sorts [{sort, label, selected}], notes. Only the first 24 items of the grid in the site's own order are offered: the site loads further items as the shopper scrolls, and that is not offered (use a sort or on_sale to reach other items). total is the site's own count. min_price and max_price are the lowest and highest prices the site shows for the item's variants, min_regular_price and max_regular_price its regular prices next to them; on_sale and promotional_sale are the site's own flags, badge its own label, rating and review_count as the grid gives them. Other filters of the site's filter panel are not offered`;
const SLOW =
  "This page can take 20 to 60 s: allow a client timeout of 180 s. Some calls fail at the source; Scavio retries once, then answers an unbilled 502.";

const country = z.enum(["us"]).optional()
  .describe("us (default): Scheels (scheels.com, one US store), prices in USD. No other market is offered.");
const productId = z.string().min(3).max(90).regex(/^[A-Za-z0-9][A-Za-z0-9-]{2,80}$/).optional()
  .describe("The product id as the site writes it (items[].product_id of search), e.g. 35481-104050. Send one of product_id, sku or url.");
const sku = z.string().regex(/^\d{6,14}$/).optional()
  .describe("Or a variant's SKU, digits only (variants[].sku of get_scheels_product, items[].sku of search), e.g. 19277618041: that variant is marked requested.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.scheels.com/p/35481-104050.");
const zip = z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/);
const state = z.string().regex(/^[A-Za-z]{2}$/);
const skuItem = z.string().regex(/^\d{6,14}$/);
const storeNumber = z.string().regex(/^\d{1,3}$/);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("most_popular (default), newest, price_asc or price_desc (the site's four sorts)."),
  on_sale: z.boolean().optional()
    .describe("true: only the items the site flags as on sale (its own On Sale refinement)."),
};

export function registerScheelsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/scheels/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_scheels",
    `Keyword search on ${SITE} The first 24 items of the grid, the site's four sorts and its On Sale refinement. Returns ${ECHO}, query, ${GRID}. Send a product_id or sku to get_scheels_product. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. yeti cooler. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_scheels_category",
    `The items of one category page (/c/<slug>, optionally one brand within it) on ${SITE} Same first 24 items, sorts and on_sale as search_scheels. Returns ${ECHO}, slug, brand, url, ${GRID}. A slug without a page is a charged 404; a category the site has moved answers a 404 naming its new address (ask that slug instead). ${PRICES} ${SLOW} ${ONE}`,
    {
      slug: z.string().min(1).max(140).optional()
        .describe("A category page's slug as the site links it (/c/<slug>), e.g. running-shoes, fishing-reels or flash-sale. Send slug or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.scheels.com/c/running-shoes or https://www.scheels.com/c/running-shoes/b/hoka/sale (its brand, on-sale part and sort are kept unless you send your own)."),
      brand: z.string().min(1).max(80).optional()
        .describe("With slug: only this brand in the category (the site's own /c/<slug>/b/<brand> page), e.g. HOKA. Not with url."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_scheels_brand",
    `The items of one brand's page, across the store or within one category, on ${SITE} Same first 24 items, sorts and on_sale as search_scheels. Returns ${ECHO}, slug (all across the store), brand, url, ${GRID}. A brand without a page is a charged 404. ${PRICES} ${SLOW} ${ONE}`,
    {
      brand: z.string().min(1).max(80)
        .describe("A brand name as the site shows it, e.g. YETI, Carhartt or The North Face. Required."),
      category: z.string().min(1).max(140).optional()
        .describe("Optional category slug, e.g. drinkware: the brand within that category (default: across the store)."),
      ...gridFields,
    },
    post("brand"),
  );

  server.tool(
    "get_scheels_product",
    `One product as its page shows it on ${SITE} Returns ${ECHO}, requested, product_id, name, brand, url, category, gender, age_group, min_price, max_price, on_sale, max_order_quantity, hsa_fsa_eligible, prop65_warning, restricted_states, ships_from_vendor, vendor_ship_days, signature_required, not_returnable, social_proof, callout, specifications, features, connected_products, variants [{sku, upc, color, size, width, options, price, list_price, on_sale, in_stock, online_units, coming_soon, release_date, badge, url, image, requested}], notes. price is the variant's price as shown by Scheels and list_price the price the site gives before a sale (equal when not on sale); on_sale is the site's own flag; Scavio computes no saving. online_units is the site's own exact count of units it can sell online for the variant and in_stock its own online flag, never derived by Scavio. restricted_states are the states the site does not ship the item to; ships_from_vendor is the site's own flag for items sent by the brand; social_proof and badge are the site's own labels. Product questions and answers and the review widget's summary are not returned. Units per store: get_scheels_store_stock. An unknown id or SKU is a charged 404. ${ONE}`,
    { product_id: productId, sku, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_scheels_store_stock",
    `The site's own exact units of each variant of a product at each Scheels store, from the product page on ${SITE} Send one of product_id, sku or url; filter by sku, store, state or the stores nearest a US ZIP code. Returns ${ECHO}, requested, product_id, name, brand, url, ships_from_vendor, zip, count, variants [{sku, upc, color, size, width, price, online_in_stock, online_units, store_count, stores [{store_number, name, state, units, in_stock, low_stock, distance_miles}], other_channels [{channel, units, in_stock, low_stock}]}], stores [{store_number, name, state, latitude, longitude, distance_miles}], notes. units and in_stock are Scheels' own figure and flag exactly as given, never derived or totalled by Scavio; low_stock marks a store the site lists as low on the variant (units is null when the site gives no figure). other_channels are the site's other stock channels (such as a banquet table, Scheels Hardware or Canada availability): never stores and never counted as stores. state is as the store's stock record gives it (Wichita's record reads WI). distance_miles is the straight-line distance from the ZIP's center, computed by Scavio. An unknown id or SKU is a charged 404. ${ONE}`,
    {
      product_id: productId,
      sku: z.union([skuItem, z.array(skuItem).min(1).max(50)]).optional()
        .describe("A variant's SKU (alone it names the product too), or with product_id or url one SKU or an array of up to 50 SKUs to show (default: every variant), e.g. 19277618041."),
      url: productUrl,
      store: z.union([storeNumber, z.array(storeNumber).min(1).max(50)]).optional()
        .describe("Only these store numbers (stores[].store_number of get_scheels_stores), one or an array of up to 50, e.g. 064."),
      state: state.optional().describe("Only stores in this state, a 2-letter code as the store's stock record gives it, e.g. ND."),
      zip: zip.optional().describe("Only the stores nearest to this 5-digit US ZIP code, nearest first, e.g. 58103."),
      max_stores: z.number().int().min(1).max(50).optional()
        .describe("With zip: how many of the nearest stores, 1 to 50 (default 5)."),
      in_stock_only: z.boolean().optional().describe("true: only stores with units in stock."),
      country,
    },
    post("store-stock"),
  );

  server.tool(
    "get_scheels_stores",
    `Every Scheels store as the site lists it, by state or nearest first from a US ZIP code, on ${SITE} Returns ${ECHO}, state, zip, count, stores [{store_number, name, address, address2, city, state, postal_code, latitude, longitude, phone, curbside_phone, timezone, hours [{day, opens, closes, closed}], coming_soon, coming_soon_message, closed, pickup_available, ship_to_store_available, same_day_available, pickup_location, temporary_pickup, distance_miles}], notes. phone and curbside_phone are the store's published phones; the flags are the site's own. distance_miles (with zip) is the straight-line distance from the ZIP's center, computed by Scavio. Send store_number to get_scheels_store_stock. ${ONE}`,
    {
      state: state.optional().describe("Only stores in this state, a 2-letter code, e.g. ND."),
      zip: zip.optional().describe("A 5-digit US ZIP code: stores nearest first, with their distance, e.g. 58103."),
      country,
    },
    post("stores"),
  );

  server.tool(
    "get_scheels_reviews",
    `A product's review rollup and the reviews its page shows in one visit on ${SITE} the first 3, then 20 more for each of up to 3 presses of Show More (up to 63 when the product has that many), in the widget's own order; later reviews are not offered (no paging). Returns ${ECHO}, requested, review_product_id (the style: the rollup can cover every color), rating, review_count, rating_breakdown, dimensions [{name, average, values}], incentivized_count, question_count, answer_count, comment_count, count, reviews [{review_id, rating, title, text, created_at, purchase_date, recommended, incentivized, staff_review, helpful_votes, not_helpful_votes, dimensions, photo_count}], comments [{text, created_at}], notes. Reviewer and commenter names, ids and profiles are never returned; the widget's AI-written summary is not returned. Ratings and texts are as shown by Scheels. ${SLOW} ${ONE}`,
    { product_id: productId, sku, url: productUrl, country },
    post("reviews"),
  );

  server.tool(
    "get_scheels_suggestions",
    `The searches and products the site's search box suggests for a few letters, in its own order, on ${SITE} Returns ${ECHO}, query, count, suggestions (send one to search_scheels), products [{${ITEM}}] (send a sku to get_scheels_product), notes. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(2).max(50).describe("The letters typed into the site's search box, at least 2, e.g. yet. Required."),
      country,
    },
    post("suggestions"),
  );
}
