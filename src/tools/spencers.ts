import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/spencers.ts: Spencer's and Spirit Halloween (spencersonline.com and
// spirithalloween.com, one company; brand = spencers | spirithalloween on every endpoint, ids are per brand). US store,
// USD, prices national. 1 credit per tool. Rules the backend enforces and zod here does not: product, store-stock and
// reviews need one of product_id or url; category needs exactly one of path, url or category_id; stores needs exactly
// one of zip, state (city goes with state) or url, and radius goes with zip; store-stock needs zip or address (one of
// them); at most 5 filters. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const BRANDS = ["spencers", "spirithalloween"] as const;
const SORTS = ["featured", "newest", "top_rated", "price_asc", "price_desc", "best_sellers"] as const;
const MAX_PAGE = 250;
const MAX_REVIEW_PAGE = 10;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE =
  "Spencer's and Spirit Halloween (spencersonline.com and spirithalloween.com, one company): brand picks the store (spencers default, spirithalloween). US store, prices in USD and national (the same online and in every store); ids are per brand.";
const ECHO = "brand, brand_name, country (us), currency (USD)";
const PRICES =
  "price and original_price are as shown by Spencer's / Spirit Halloween (on_sale when the price is below the original price); promotions are the site's own text and are never applied to a price.";
const ITEM =
  "product_id, sku, style_sku, name, url, image, price, original_price, on_sale, online_stock_units, rating, review_count, size, gender, age_group, product_type, product_brand, categories, category_ids, promotions";
const GRID = `filters, in_stock, sort, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], facets [{name, label, options [{value, count}]}], sort_options [{value, label}], notes`;
const SEASON =
  "Spirit Halloween stores are seasonal: Halloween stores open in late summer and close after Halloween; off-season its store locator lists only the Spirit Christmas pop-ups with their planned open and close dates.";

const brand = z.enum(BRANDS).optional()
  .describe("spencers (default; spencersonline.com) or spirithalloween (spirithalloween.com). Ids are per brand.");
const productId = z.string().regex(/^\d{4,7}$/).optional()
  .describe("A product id: items[].product_id of search_spencers, or the number in a product link (e.g. 175091). Send product_id or url.");
const productUrl = z.string().min(20).max(500).optional()
  .describe("Or a Spencer's or Spirit Halloween product link, e.g. https://www.spencersonline.com/product/16-inch-black-base-magma-lava-lamp/175091.uts (sets brand).");

const gridFields = {
  brand,
  sort: z.enum(SORTS).optional()
    .describe(`The site's six sorts: ${SORTS.join(", ")}. Omitted: the site's default order.`),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe("Page, from 1. A page past the last answers count 0."),
  page_size: z.union([z.literal(24), z.literal(48)]).optional()
    .describe("Items per page: 24 or 48 (default 48), the site's own page sizes."),
  filters: z.record(z.string(), z.string().min(1).max(80)).optional()
    .describe("Facet filters as facet name to one value, both from an answer's facets (e.g. size_display_name, license_display_name, color_display_name, gender_display_name, product_classification), up to 5, e.g. {\"size_display_name\": \"XL\"}."),
  in_stock: z.boolean().optional().describe("true: items in stock online only."),
};

export function registerSpencersTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/spencers/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_spencers",
    `Keyword search on ${SITE} Facet filters (size, license, color, gender, product type and more, from facets), in_stock, the site's six sorts, 24 or 48 per page. A keyword the site answers with a category page returns that category's items (redirected_to). Returns ${ECHO}, query, redirected_to, ${GRID}. ${PRICES} online_stock_units is the online stock the site's search lists; it can lag get_spencers_product. ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. lava lamp."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_spencers_category",
    `The items of one category (a path, link or number from get_spencers_categories: departments, licenses and fandoms, sale and clearance with their price buckets) on ${SITE} Same filters and sorts as search_spencers. Returns ${ECHO}, category_id, path, url, ${GRID}. ${PRICES} An unknown category is a charged 404. ${ONE}`,
    {
      path: z.string().min(10).max(300).optional()
        .describe("A category path from get_spencers_categories, e.g. /category/room-decor/lava-lamps/pc/5531/310.uts. Send exactly one of path, url or category_id."),
      url: z.string().min(20).max(500).optional()
        .describe("Or a category link, e.g. https://www.spencersonline.com/category/clearance/3257.uts (sets brand)."),
      category_id: z.string().regex(/^\d{1,7}$/).optional()
        .describe("Or a category number (categories[].category_id, e.g. 310)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_spencers_categories",
    `The site menu of ${SITE} Returns ${ECHO}, section_count, category_count, categories [{name, category_id, path, url, children [...]}] (a group without a path is a heading), notes. A path or category_id goes to get_spencers_category; licenses and fandoms are categories too. ${ONE}`,
    { brand },
    post("categories"),
  );

  server.tool(
    "get_spencers_product",
    `One product with every color and size on ${SITE} Returns ${ECHO}, product_id, master_sku, name, url, product_brand, category, license, breadcrumbs [{name, url}], price, price_max, original_price, on_sale, on_clearance, online_only, print_on_demand, ship_to_me_units, fulfillment {ship_to_me, pickup_in_store, same_day_delivery}, rating, review_count, details, images, variant_count, variants [{variant_id, sku, color, size, price, original_price, on_sale, ship_to_me_units, availability, online, pickup_in_store, ship_to_store, always_in_stock}], notes. ${PRICES} Store units are on get_spencers_store_stock. A dead id is a charged 404. ${ONE}`,
    { product_id: productId, url: productUrl, brand },
    post("product"),
  );

  server.tool(
    "get_spencers_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count, suggestions (texts), did_you_mean, redirect_url, total_products, products [{product_id, name, url, image, price, original_price, rating, review_count}], categories [{name, category_id, path, url}], notes. ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. lava."),
      brand,
    },
    post("suggestions"),
  );

  server.tool(
    "get_spencers_stores",
    `The brand's stores from its store locator on ${SITE} Send one of: zip (the stores of the nearest cities in the ZIP's state within radius, nearest first; stores across a state line are not included, send that state), state (its cities [{name, city, url, latitude, longitude}]), state + city or a locator link (that city's stores). Returns ${ECHO}, zip, state, city, radius_mi, directory, count, stores [{store_id, name, address_lines, city, state, postal_code, country, latitude, longitude, phone, hours [{day, open, close}], open_date, planned_open_date, planned_close_date, url, distance_mi (zip only)}] or cities, notes. Spencer's lists US and Canadian stores. Phones are the stores' business lines. ${SEASON} Answers take 3 to 15 s; allow a client timeout of 180 s. ${ONE}`,
    {
      zip: z.string().min(5).max(10).optional().describe("A 5-digit US ZIP code, e.g. 60504."),
      radius: z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]).optional()
        .describe("With zip: miles, 10, 25, 50 (default) or 100."),
      state: z.string().length(2).optional()
        .describe("Or a 2-letter state (Spencer's also Canadian provinces): its cities. With city: that city's stores."),
      city: z.string().min(2).max(60).optional().describe("With state: one city's stores, e.g. Aurora."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a store locator state or city page link, e.g. https://stores.spencersonline.com/il/aurora/ (sets brand)."),
      brand,
    },
    post("stores"),
  );

  server.tool(
    "get_spencers_store_stock",
    `Store pickup for one product near a US ZIP or a city on ${SITE} As the product page's store picker shows it, for one variant (color and size). Returns ${ECHO}, product_id, name, master_sku, zip, address, variant {variant_id, sku, color, size}, count, available_count, stores [{store_id, name, mall, address_lines, city, state, zip, distance_mi, status, available, pickup_text}] (up to 10 nearest), store_units {store_id, store_name, variants [{variant_id, sku, color, size, state, units, message, low_stock_message}]} (exact units per variant at one store, as the page shows them), same_day_delivery {available, store_id, store_name, city, state, zip, stores_in_range} (zip only; null fields when not offered), message, notes. ${SEASON} Spirit Halloween store pickup is offered only while its Halloween stores are open (about August to October); outside that window the answer is empty (charged, with a note). Answers take 8 to 20 s; allow a client timeout of 180 s. ${ONE}`,
    {
      product_id: productId,
      url: productUrl,
      zip: z.string().min(5).max(10).optional().describe("A 5-digit US ZIP code, e.g. 33101. Send zip or address."),
      address: z.string().min(4).max(80).optional().describe('Or a city and a 2-letter state, e.g. "Dallas, TX".'),
      variant_id: z.string().regex(/^\d{4,8}$/).optional()
        .describe("The variant (color and size) to check: a variants[].variant_id of get_spencers_product. Default: the first variant."),
      store_id: z.string().regex(/^\d{5}$/).optional()
        .describe("The store for store_units: a 5-digit stores[].store_id (e.g. 00622). Default: the nearest store with the item."),
      brand,
    },
    post("store-stock"),
  );

  server.tool(
    "get_spencers_reviews",
    `One page (6, newest first) of a product's reviews with the review summary on ${SITE} Returns ${ECHO}, product_id, review_page_id, total_reviews, rating_count, average_rating, rating_distribution, recommended_ratio, sub_ratings [{name, value}], page, page_size, pages_total, has_more, count, reviews [{id, rating, title, text, created_at, recommended, helpful_votes, not_helpful_votes, verified_buyer, staff_reviewer, sub_ratings, photo_count}], notes. No reviewer names, nicknames, locations or photo captions. Slow: answers take 10 to 45 s (later pages longer); allow a client timeout of 180 s. A dead id is a charged 404. ${ONE}`,
    {
      product_id: productId,
      url: productUrl,
      page: z.number().int().min(1).max(MAX_REVIEW_PAGE).optional()
        .describe(`Review page (6 per page), 1 to ${MAX_REVIEW_PAGE}.`),
      brand,
    },
    post("reviews"),
  );
}
