import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/underarmour.ts: Under Armour (www.underarmour.com, the brand's own store). 1 credit
// per call on every tool and market. Search and product are offered in us and de (Germany, EUR, German); reviews,
// stores and store are US only. Rules the backend enforces and zod here does not: product and reviews need exactly
// one of path or url; store needs exactly one of store_id or url; a link must be on an offered store and match
// country; the German store takes no sort but its own order and no filters; filters take at most 3 facet ids, ONE
// value each (facets[].id -> facets[].values[].value as returned), and the price and starRating boxes are not
// offered as filters. Search can take 12 to 75 s, up to about 135 s (allow 180 s); product, reviews, stores and store
// answer in 2 to 13 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Under Armour (www.underarmour.com, the brand's own store).";
const MARKETS = "us (default: www.underarmour.com/en-us, USD) or de (www.underarmour.de/de-de, Germany, EUR, in German)";
const PRICES =
  "Prices are as shown by Under Armour in the store's currency: price is the price it sells at today and list_price the site's own list price (the same figure when nothing is reduced), with the site's promotion callouts and their end dates as written; Scavio computes no saving. members_only is the site's own flag for items or colors sold to signed-in members only: they carry no price, nor does a SKU the site marks exclusive (exclusive_type).";
const ITEM =
  "style_id, name, sub_header, product_path, url, image, price_min, price_max, list_price_min, list_price_max, members_only, exclusive_type, orderable, preorderable, coming_soon_message, badges, promotions [{message, details, ends}], color_count, colors [{color, name, hex, orderable, members_only, price_min, price_max, list_price_min, list_price_max, image}]";
const SLOW =
  "Slow: usually 12 to 75 s, up to about 135 s; allow up to 180 s. When the site does not answer, the call fails without a charge, and a later try usually works.";
const FAST = "Usually 2 to 13 s.";
const US_ONLY = { country: z.enum(["us"]).optional().describe("us (default): the US store, the only one offered here.") };
const market = z.enum(["us", "de"]).optional().describe(`The store: ${MARKETS}.`);

export function registerUnderarmourTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/underarmour/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_underarmour",
    `The results of the search box of ${SITE} for the words typed: 24 items a page with the site's total and its own refinement boxes with counts (gender, product type, category, sport, color, size, fit, team, collection, age group, features and more), usable as filters on the US store. Sorts: now_trending (the site's own order) or price_low_high, on the US store only. Category pages are not available: the refinements stand in for them (e.g. {"gender": "Womens"}). Markets: ${MARKETS}; the German store returns its own order only and takes no filters, its refinement boxes are listed under reference_facets for reference only. Returns store, country, language, currency, query, url, sort, page, page_size, total, total_pages, has_more, count, filters, items [{${ITEM}}], facets [{id, name, values [{value, count, selected}]}], reference_facets (the price and rating boxes, for reference only), sorts [{id, label}], notes. Send an item's product_path to get_underarmour_product for every SKU with exact online units. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. hoodie. Required."),
      sort: z.enum(["now_trending", "price_low_high"]).optional()
        .describe("now_trending (default: the site's own order) or price_low_high. US store only; the German store returns its own order."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page, 1-100, 24 items a page (default 1)."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(100), z.number()])).optional()
        .describe('The site\'s own refinements: an answer\'s facets[].id to ONE of its facets[].values[].value, exactly as returned, e.g. {"gender": "Womens"}, {"subsilhouette": "Hoodies and Sweatshirts"} or {"icons": "Keeps You Warm"}. One value per filter, at most 3 filters. US store only; price and rating boxes are not offered as filters.'),
      country: market,
    },
    post("search"),
  );

  server.tool(
    "get_underarmour_product",
    `One style as its page gives it on ${SITE} with every color and every SKU. Markets: ${MARKETS}; each answers in its own currency and language. Returns store, country, language, currency, requested, style_id, name, sub_header, gender, division, silhouette, fit_type, url, product_path, price_min, price_max, list_price_min, list_price_max, members_only, exclusive_type, orderable, preorderable, preorder_message, coming_soon_message, badges, promotions [{message, details, ends}], description, features, specs, care, icons, breadcrumbs, rating {average, count}, image, sizes [{size, name, orderable}], lengths [{length, orderable}], color_count, colors [{color, name, colorway, hex, orderable, new_color, members_only, price_min, price_max, list_price_min, list_price_max, promotions, image}], sku_count, variants [{sku, upc, color, size, length, price, list_price, online_units, orderable, preorderable, purchase_limit, exclusive_type}], notes. online_units is Under Armour's own EXACT count of units available to sell online for that SKU, never derived or totalled by Scavio; purchase_limit is the site's own per-order limit, not a unit count. Store stock is not available. ${PRICES} A style the site does not offer is a charged 404. ${FAST} ${ONE}`,
    {
      path: z.string().min(8).max(400).optional()
        .describe("A product's path as the site links it (items[].product_path of search_underarmour), e.g. /p/ua_rival_fleece_mens_hoodie/1379861.html. The site's own name part is needed. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.underarmour.de/de-de/p/ua-icon-fleece/6013544.html (its store picks the market)."),
      color: z.string().min(3).max(10).optional()
        .describe("One color code (colors[].color), e.g. 001: variants lists that color's SKUs only."),
      country: market,
    },
    post("product"),
  );

  server.tool(
    "get_underarmour_reviews",
    `The first 10 reviews of a product as its page on ${SITE} gives them, in the site's own order, with the site's own totals: average, total, rating distribution, recommendation counts, secondary rating averages (such as size and comfort) and question and answer counts. Later pages are not available. Reviewer names, nicknames, ids and locations are never returned. US store only. Returns store, country, language, currency, requested, style_id, url, average, total, distribution [{rating, count}], recommended {yes, no}, secondary_averages [{id, average, range}], question_count, answer_count, count, reviews [{review_id, rating, title, text, submitted_at, recommended, ratings_only, syndicated, featured, badges, secondary_ratings [{id, value, range}], helpful_yes, helpful_no, photo_count, brand_responses [{text, date}]}], notes. ${FAST} ${ONE}`,
    {
      path: z.string().min(8).max(400).optional()
        .describe("A product's path as the site links it (items[].product_path of search_underarmour), e.g. /p/ua_rival_fleece_mens_hoodie/1379861.html. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on www.underarmour.com/en-us."),
      ...US_ONLY,
    },
    post("reviews"),
  );

  server.tool(
    "get_underarmour_stores",
    `Under Armour's own store directory on www.underarmour.com. Without region: every country with its regions as the directory page lists them (US states, Canadian provinces, or one whole-country entry such as AE/*). With region (e.g. US/TX): that region's stores (Brand Houses, Factory Houses and other Under Armour stores) with their ids and pages; address, phone and hours come from get_underarmour_store. There is no ZIP search, and store stock is not available. Returns store, url, region, then country_count, region_count, countries [{country, regions [{region, name, url}]}] for the directory, or title, count, stores [{store_id, name, url}] for a region; notes. ${FAST} ${ONE}`,
    {
      region: z.string().min(3).max(50).optional()
        .describe("Omit for the directory; or one regions[].region of the directory, e.g. US/TX, CA/ON or AE/*, for that region's stores."),
      ...US_ONLY,
    },
    post("stores"),
  );

  server.tool(
    "get_underarmour_store",
    `One Under Armour store as its page on www.underarmour.com gives it: name, store number, store type, address, the store's published phone, weekly hours, special hours as written (dates as MM/DD/YYYY), coordinates and in-store pickup flag. Store stock is not available. Returns store, store_id, store_number, name, store_type, in_store_pickup, url, address {street, street2, city, state, postal_code, country}, phone, hours [{day, hours}], special_hours [{date, hours}], latitude, longitude, notes. ${FAST} ${ONE}`,
    {
      store_id: z.string().min(1).max(41).optional()
        .describe("A store id as stores[].store_id of get_underarmour_stores gives it, e.g. UABH-10300LPPS2. Send store_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a store page link, e.g. https://www.underarmour.com/en-us/stores/detail/UABH-10300LPPS2/."),
      ...US_ONLY,
    },
    post("store"),
  );
}
