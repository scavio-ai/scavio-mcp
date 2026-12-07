import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/sharkninja.ts: SharkNinja (sharkninja.com and its country stores, Shark and Ninja
// sold on one site). 1 credit per call on every tool and market. Search, category, product, variant and suggestions
// are offered in us (USD), ca (CAD, en or fr), gb (GBP), de (EUR, German), fr (EUR, French), pl (PLN, Polish) and mx
// (MXN, Spanish); reviews is US only. Rules the backend enforces and zod here does not: the language must belong to
// the country (en or fr on ca, the store's own language elsewhere); the sort must be one the store offers
// (best_match, price_asc, price_desc everywhere; top_sellers on ca, pl and mx; highest_rated on ca and pl;
// most_popular on mx); category needs exactly one of path or url; product and reviews need pid or url; a link must be
// on a SharkNinja store and match country / language; filters take at most 6 facet ids (brand counts as one), up to
// 10 values each, and the price band goes in min_price / max_price. Pages usually take 2 to 15 s, variant and
// suggestions 1 to 8 s; reviews usually 20 to 60 s, up to about 180 s (allow 180 s). No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "SharkNinja (sharkninja.com and its country stores, where Shark and Ninja are sold on one site)";
const MARKETS =
  "us (default: sharkninja.com, USD), ca (CAD, language en or fr), gb (GBP), de (EUR, German), fr (EUR, French), pl (PLN, Polish) or mx (MXN, Spanish)";
const PRICES =
  "Prices are as shown by SharkNinja in the store's currency: price is the price it sells at today and list_price the struck price it shows next to it (null when none is shown), with the site's own badges and promotion texts as written; Scavio computes no saving.";
const ITEM =
  "pid, name, brand, category, model, url, price, price_max, list_price, badges, promotions, features, availability, members_only, colors [{value, name, variant_id, selectable}]";
const GRID_RETURNS = `sort, site_sort, page, page_size, total, has_more, count, brand, filters, min_price, max_price, items [{${ITEM}}], facets [{id, name, options [{value, label, selected, min_price, max_price}]}], sorts [{id, label}], notes`;
const GRID_NOTE =
  "SharkNinja shows no count per filter option. A grid shows no stock: call get_sharkninja_variant for a color's availability.";
const PAGE_TIME = "Usually 2 to 15 s.";
const CALL_TIME = "Usually 1 to 8 s.";
const REVIEWS_SLOW =
  "Slow: usually 20 to 60 s, up to about 180 s with a retry; allow up to 180 s. When the site does not answer, the call fails without a charge, and a later try usually works.";

const country = z.enum(["us", "ca", "gb", "de", "fr", "pl", "mx"]).optional().describe(`The store: ${MARKETS}. Other SharkNinja stores are not offered.`);
const language = z.enum(["en", "fr", "de", "pl", "es"]).optional()
  .describe("Only the Canadian store has two languages: en (default) or fr. Every other store has its own language and needs none (en on us and gb, de on de, fr on fr, pl on pl, es on mx); a language the store does not offer is refused.");
const US_ONLY = {
  country: z.enum(["us"]).optional().describe("us (default): the US store, the only one offered here."),
  language: z.enum(["en"]).optional().describe("en (default): the only language offered here."),
};
const filterValue = z.union([z.string().min(1).max(120), z.number()]);
const grid = {
  sort: z.enum(["best_match", "price_asc", "price_desc", "top_sellers", "highest_rated", "most_popular"]).optional()
    .describe("best_match, price_asc or price_desc on every store; top_sellers on the Canadian, Polish and Mexican stores; highest_rated on the Canadian and Polish stores; most_popular on the Mexican store only. Omit for the site's own default order; a sort the store does not offer is refused."),
  page: z.number().int().min(1).max(60).optional()
    .describe("Page, 1-60, 16 items a page, the site's own page size (default 1)."),
  brand: z.enum(["shark", "ninja"]).optional()
    .describe("shark or ninja: the site's own brand filter (counts as one of the 6 filters)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value exactly as returned, or an array of them, e.g. {"classificationSubSubCategory": "Air Fryers"} or {"color": ["Black", "White"]}. At most 6 filters, brand included. A value the site does not apply is a charged 404. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(1000000).optional()
    .describe("Lowest price in the store's currency (the price facet's options carry min_price / max_price)."),
  max_price: z.number().min(0).max(1000000).optional()
    .describe("Highest price in the store's currency."),
};

export function registerSharkninjaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/sharkninja/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_sharkninja",
    `The results of the search box of ${SITE} for the words typed: 16 items a page with the site's total, its own filters (brand, category, product type, price band, color, collection, features and more) and its sorts. Page 2 and later carry items, total and sorts; the filters come with page 1. When the site answers a search with one of its category pages, landing_url names it. Markets: ${MARKETS}; each answers in its own currency and language. Returns store, country, language, currency, query, landing_url, ${GRID_RETURNS}. Send an item's colors[].variant_id to get_sharkninja_variant for its stock, or its pid to get_sharkninja_product. ${GRID_NOTE} ${PRICES} The site's own no-results answer is a charged empty list. ${PAGE_TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. air fryer. Required."),
      ...grid,
      country,
      language,
    },
    post("search"),
  );

  server.tool(
    "get_sharkninja_category",
    `One category page of ${SITE} (e.g. /vacuums-air-care/vacuum-cleaners or /kitchen/small-kitchen-appliances, as breadcrumbs link them): 16 items a page with the site's total, its filters and its sorts. Markets: ${MARKETS}; a /fr path prefix is the Canadian store in French. Returns store, country, language, currency, path, url, ${GRID_RETURNS}. ${GRID_NOTE} ${PRICES} A path the store does not have is a charged 404. ${PAGE_TIME} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A category path as breadcrumbs and the site's menu link it, e.g. /kitchen/small-kitchen-appliances. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on a SharkNinja store (its store and language pick the market)."),
      ...grid,
      country,
      language,
    },
    post("category"),
  );

  server.tool(
    "get_sharkninja_product",
    `One product as its page on ${SITE} gives it: the variant shown with its price and struck price, the price range across its variants, badges, breadcrumbs, what is in the box, every color it comes in with its own price, the review widget's rating and count, and the 8 reviews the page lists (on the European and Mexican stores these can be in English, as the site shows them). No stock here: the page's own product data can lag, so call get_sharkninja_variant with a variants[].sku for availability. Markets: ${MARKETS}. Returns store, country, language, currency, requested, pid, master_id, name, model, brand, url, price, price_max, list_price, badges, price_range {min, max}, variants [{sku, name, color, price, currency, url, image}], variant_count, breadcrumbs [{name, url}], in_the_box, rating {average, count}, reviews [{id, rating, title, text, date_created, date_published, incentivized, photo_count}], review_count, images, notes. Reviewer names are never returned; SharkNinja shows no UPCs or unit counts. ${PRICES} A product the store does not offer is a charged 404. ${PAGE_TIME} ${ONE}`,
    {
      pid: z.union([z.string().min(2).max(61), z.number()]).optional()
        .describe("A model number: items[].pid of search_sharkninja, variants[].sku of a product, or the id that ends a product link, e.g. AF181. Send pid or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a SharkNinja store (its store and language pick the market)."),
      country,
      language,
    },
    post("product"),
  );

  server.tool(
    "get_sharkninja_variant",
    `One variant (a color) of a product on ${SITE}, as its page shows it when that color is picked: price, struck price, the site's own stock flag and message (e.g. Out of Stock), the back-in-stock date exactly as it shows it, its low-stock flag, discontinued and coming-soon flags, the most one order may hold, every color with the site's flags, promotion texts, what is in the box, warranty and the product details. SharkNinja shows no unit counts, no UPCs and no store stock. Markets: ${MARKETS}. Returns store, country, language, currency, requested, variant_id, product_type, master_id, name, brand, url, price, price_max, list_price, members_only, available, availability_messages, in_stock_date, limited_stock, ready_to_order, online, discontinued, coming_soon, subscription_available, min_order_quantity, max_order_quantity, promotions, colors [{value, name, selected, selectable, variant_id, hex}], options, in_the_box, warranty, details [{label, value}], images, notes. ${PRICES} An item sold to signed-in members only carries no price. A variant the store does not offer is a charged 404. ${CALL_TIME} ${ONE}`,
    {
      variant_id: z.union([z.string().min(2).max(61), z.number()])
        .describe("A variant's model number: variants[].sku of get_sharkninja_product, colors[].variant_id of a search item or variant, or the id that ends a product link, e.g. AF181SD. Required."),
      country,
      language,
    },
    post("variant"),
  );

  server.tool(
    "get_sharkninja_suggestions",
    `What the search box of ${SITE} suggests for the words typed so far: its top products with their ids and the price text it shows, categories and popular searches. Markets: ${MARKETS}. Returns store, country, language, currency, query, count, product_count, category_count, term_count, products [{pid, name, url, price, list_price, price_text, list_price_text}], categories [{name, url}], terms, notes. Send a pid to get_sharkninja_product, a category url to get_sharkninja_category, a term to search_sharkninja. ${CALL_TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the search box so far, e.g. blend. Required."),
      country,
      language,
    },
    post("suggestions"),
  );

  server.tool(
    "get_sharkninja_reviews",
    `The reviews of a product on ${SITE} as its page loads them: the first 8 in the site's order, the reviews with photos it loads (up to 50 of the site's total) and the site's own totals: total ratings, listed reviews, average, rating distribution, recommendation counts, sub-rating averages and question and answer counts. Each review carries the site's own incentivized-review and verified-buyer badges, and SharkNinja's own reply where it gave one. Later pages of reviews are not available. Reviewer names, nicknames, ids and locations are never returned. US store only (get_sharkninja_product returns the 8 reviews a product page lists on every store). Returns store, country, language, currency, requested, review_product_id, total_reviews, listed_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, secondary_ratings_averages, question_count, answer_count, count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, product_reviewed, language, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photo_count, brand_response {text, date}}], photo_review_total, photo_review_count, photo_reviews, notes. ${REVIEWS_SLOW} ${ONE}`,
    {
      pid: z.union([z.string().min(2).max(61), z.number()]).optional()
        .describe("A model number: items[].pid of search_sharkninja or pid / variants[].sku of get_sharkninja_product, e.g. BC151WH. Send pid or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on sharkninja.com."),
      ...US_ONLY,
    },
    post("reviews"),
  );
}
