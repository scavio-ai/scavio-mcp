import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/tesco.ts (Tesco, the UK's largest supermarket: tesco.com, GBP, country gb, default;
// tesco.ie, EUR, country ie). 2 credits a call in gb, 1 in ie, on every tool. Rules the backend enforces and zod here does
// not: product takes exactly one of product_id or url; offer exactly one of promotion_id or url. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call.

const SITE =
  "Tesco online groceries (the UK's largest supermarket): tesco.com (UK, GBP; country gb, the default) or tesco.ie (Ireland, EUR; country ie)";
const CREDITS =
  "2 credits in gb, 1 in ie (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.";
const MARKET = "store, country, currency, language";
const PRICE =
  "price (the regular price, a number in the market's currency), currency, unit_price, unit_of_measure, promotions [{promotion_id (the input of get_tesco_offer), description (e.g. Any 2 for £4 Clubcard Price), clubcard_price (true for a Clubcard Price offer), start, end, unit_price_text, was_price (as the page states it, on Marketplace sellers' offers; null otherwise), url}]";
const ITEM = `position, product_id (the input of get_tesco_product), tpnb, gtin, title, brand, url, image, ${PRICE}, status, for_sale, available, restrictions [{type, message, applies}], rating, review_count, sponsored, is_new, source (tesco or marketplace), kind (grocery, marketplace or clothing), seller_name (Marketplace sellers' business name where the page states it), category_path {super_department, department, aisle, shelf}, aldi_price_match, low_everyday_price, low_price_promise, bulk_buy_limit (each flag as shown by Tesco)`;
const FACETS =
  "facets {groups [{id, name, values_total, values [{name, value, count, selected}]}], offer_count, new_count} (the shop's filter lists with counts, as information only: they are not inputs)";
const CLUBCARD = "Clubcard Prices are listed as shown by Tesco, with their dates; they need a Clubcard or the Tesco app.";
const NOT_BUILT =
  "Not available: store or postcode prices (Tesco's online price is national per market), search suggestions, reviews past the 10 most recent, delivery and collection slots, and the facet filters as inputs.";

const SORTS = ["relevance", "price_asc", "price_desc"] as const;

const country = () =>
  z.enum(["gb", "ie"]).optional()
    .describe("gb (default): Tesco UK, tesco.com, prices in GBP, 2 credits a call. ie: Tesco Ireland, tesco.ie, prices in EUR, 1 credit a call.");
const page = () => z.number().int().min(1).max(400).optional().describe("Page (default 1); total_pages says how deep the list goes.");
const sort = () => z.enum(SORTS).optional().describe("relevance (default), price_asc or price_desc (the shop's own three orders).");

export function registerTescoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/tesco/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_tesco",
    `Search ${SITE}: query, page, sort (relevance, price_asc, price_desc), count (24 or 48). Returns ${MARKET}, query, actual_query, match_type (exact, or fuzzy when the shop shows its closest matches), sort, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], ${FACETS}, notes. A search with no match answers 200 with count 0. ${CLUBCARD} ${NOT_BUILT} ${CREDITS}`,
    {
      query: z.string().min(1).max(200).describe("Search text, as typed in the shop's search box, e.g. 'semi skimmed milk'."),
      country: country(),
      page: page(),
      sort: sort(),
      count: z.union([z.literal(24), z.literal(48)]).optional().describe("Products per page: 24 (default) or 48."),
    },
    post("search"),
  );

  server.tool(
    "get_tesco_product",
    `One product on ${SITE} in full, by product id or link: ${MARKET}, product_id_requested, product_id, tpnb, base_product_id, gtin, title, brand, url, kind, source, seller_name, seller_badges, price, currency, unit_price, unit_of_measure, clubcard_price {price, valid_from, valid_until, promotion_id, description, unit_price_text} (the Clubcard Price as shown by Tesco, with its dates; null when the page shows none), promotions, status, for_sale, available, availability, restrictions, aldi_price_match, low_everyday_price, low_price_promise, is_new, bulk_buy_limit, deposit_amount, average_weight, category_path, breadcrumbs [{name, path, url}], image, images, description, pack_size [{value, units}], net_contents, drained_weight, number_of_uses, ingredients, ingredient_allergens (marked in bold by Tesco), allergens [{name, values}], nutrition {columns, rows [{name, values}]}, guideline_daily_amounts {per, items [{name, value, percent_ri}]}, storage, preparation_and_usage, origin [{title, value}], features, warnings, safety_warning, lower_age_limit, manufacturer_address, rating {average, count, distribution}, reviews {total, count, items [{review_id, rating, rating_range, title, text, submitted_at, verified_buyer, syndicated, syndication_source, promotional_review, sampled_review}]} (the 10 most recent; reviewer names are not returned), notes. An id the shop does not have is a charged 404. ${CREDITS}`,
    {
      product_id: z.union([z.string().min(5).max(12), z.number().int().positive()]).optional()
        .describe("A Tesco product id (items[].product_id, the tpnc in the product link, e.g. '254656543'). Send this or url."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a product link: https://www.tesco.com/shop/en-GB/products/<id> (tesco.ie: /shop/en-IE/products/<id>). A tesco.ie link answers for ie."),
      country: country(),
    },
    post("product"),
  );

  server.tool(
    "get_tesco_category",
    `One category's products on ${SITE} by browse path or link, with sort and paging: ${MARKET}, category, url, sort, page, page_size (24), total, total_pages, has_more, count, items [{${ITEM}}], subcategories [{name, count, path}], ${FACETS}, notes. A path the shop does not have is a charged 404. ${CREDITS}`,
    {
      category: z.string().min(1).max(400)
        .describe("A browse path (get_tesco_categories subcategories[].path or top_categories[].path, e.g. 'groceries-and-essentials/fresh-food/milk-butter-and-eggs' in gb, 'fresh-food/fresh-fruit' in ie) or a tesco.com / tesco.ie browse link."),
      country: country(),
      page: page(),
      sort: sort(),
    },
    post("category"),
  );

  server.tool(
    "get_tesco_categories",
    `The category tree of ${SITE}, one level at a time: ${MARKET}, category, url, total_products, count, subcategories [{name, count, path}] (the level under category with the shop's product count in each; path is the input of get_tesco_category and of this tool), top_categories [{id, name, path, children [{id, name, path}]}] (the shop's top menu), notes. ${CREDITS}`,
    {
      category: z.string().min(1).max(400).optional()
        .describe("A browse path to list the level under it (default: groceries-and-essentials in gb, fresh-food in ie)."),
      country: country(),
    },
    post("categories"),
  );

  server.tool(
    "get_tesco_offers",
    `Every product on offer on ${SITE}, 24 a page, with each offer's text and dates: ${MARKET}, clubcard_only, page, page_size, total (the shop's count; it stops at 10000 in gb), total_pages, has_more, page_rows, count, items [{${ITEM}}], ${FACETS}, notes. clubcard_only true keeps the rows with a Clubcard Price offer. ${CLUBCARD} ${CREDITS}`,
    {
      country: country(),
      page: page(),
      clubcard_only: z.boolean().optional().describe("true: keep the rows of the page that carry a Clubcard Price offer."),
    },
    post("offers"),
  );

  server.tool(
    "get_tesco_offer",
    `The products in one promotion on ${SITE} (e.g. Any 2 for £4 Clubcard Price - Selected Tesco Fruits), by promotion id or link: ${MARKET}, promotion_id, promotion {promotion_id, description, clubcard_price, start, end}, url, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], ${FACETS}, notes. A promotion id the shop does not have is a charged 404. ${CREDITS}`,
    {
      promotion_id: z.union([z.string().min(5).max(12), z.number().int().positive()]).optional()
        .describe("A Tesco promotion id (items[].promotions[].promotion_id, digits, e.g. '103531952'). Send this or url."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a promotion link: https://www.tesco.com/shop/en-GB/promotions/<id>."),
      country: country(),
      page: page(),
    },
    post("offer"),
  );

  server.tool(
    "find_tesco_stores",
    `Tesco stores near a postcode, Eircode or town, closest to the search location at the top, 10 per answer (${SITE}): ${MARKET}, query, radius_miles, offset, total, count, has_more, search_location {city, region, postal_code, country_code, latitude, longitude}, stores [{position, store_number, name, branch_name, format (Express, Superstore, Extra, Metro...), trading_status, closed, address {line1, line2, line3, city, region, postal_code, country_code}, phone, phone_international (the store's business line), latitude, longitude, distance_km, distance_miles, timezone, open_date, hours [{day, closed, intervals [{open, close}]}], holiday_hours [{date, closed, intervals}], popular_services, services [{group, services}], store_page}], notes. ${CREDITS}`,
    {
      query: z.string().min(2).max(100)
        .describe("A postcode, Eircode or town (e.g. 'M1 1AE', 'SW1A 1AA', 'Leeds'; in ie: 'D02', 'Cork')."),
      country: country(),
      radius: z.number().int().min(1).max(50).optional().describe("Search radius in miles, 1 to 50 (default 10)."),
      offset: z.number().int().min(0).max(490).optional().describe("Stores to skip (10 per answer): 0, 10, 20..."),
    },
    post("stores"),
  );
}
