import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/woolworths.ts (Woolworths Australia, woolworths.com.au, Australia's largest
// supermarket chain; Australia only, AUD; not Woolworths New Zealand or Woolworths South Africa). 1 credit; category and
// specials 2; store_stock 2 with latitude / longitude, 3 with a postcode. Rules the backend enforces and zod here does
// not: product takes stockcode or url; stores takes postcode or suburb (one of them); store_stock takes postcode or
// latitude + longitude (one of them). No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "Woolworths Australia (woolworths.com.au, Australia's largest supermarket chain; Australia only, prices in AUD; not Woolworths New Zealand or Woolworths South Africa)";
const BILL = "credits_used is what was charged. Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit (${BILL}) Allow a client timeout of at least 120 s.`;
const TWO = `2 credits (${BILL}) Allow a client timeout of at least 180 s.`;
const PRICE =
  "Prices are Australian dollars as numbers (4.7 = $4.70), the national online price Woolworths shows a visitor without an account (per-store prices and Everyday Rewards member prices are not shown without an account and are not returned): price, was_price and savings_amount (as shown by Woolworths, null when it shows none; Scavio computes no saving), instore_price, unit_price, unit_measure and unit_price_text (e.g. $2.35 / 1L), sold_by, minimum_quantity, on_special, half_price, online_only, everyday_rewards_offer, promo_tags [{type (header, centre, footer, image), promotion, text}] (verbatim as shown by Woolworths, e.g. Save $1.70, Lower shelf price, 2 for $7.50 - $3.13/100G), multi_buy {quantity, price, unit_price_text}, was_price_text, lowest_price_in_14_days (Woolworths' own tag, as shown), currency (AUD)";
const ITEM = `position (order on this page), stockcode (the input of get_woolworths_product, get_woolworths_store_stock and get_woolworths_reviews), barcode (GTIN), name, brand, size, url, image, ${PRICE}, in_stock, available, purchasable, supply_limit, age_restricted, delivery, pickup, express_delivery, is_new, sponsored (a product Woolworths promotes on the page, mixed in on top of its 36), health_star_rating, departments`;
const LIST = `total, page, page_size (36), max_page, count, has_more, items [{${ITEM}}], facets {categories, subcategories, brands, allergens, lifestyle, health_star_rating: [{value, name, count}]} (as the site returns them; often only the category counts are filled), notes`;
const STORE_ROW =
  "store_no (the input of get_woolworths_store), name, division, address {line1, line2, suburb, state, postcode}, latitude, longitude, distance_km, phone (the store's own number), utc_offset, open_now (at the time of the request), trading_hours [{day, hours, display}] (the next 7 days as Woolworths lists them, starting with Today and Tomorrow), facilities";

const SORTS = ["relevance", "price_asc", "price_desc", "unit_price_asc", "name"] as const;
const SPECIALS = ["half_price", "lower_shelf", "buy_more_save_more", "everyday_low", "seasonal"] as const;

const stockcode = () =>
  z.union([z.string().min(1).max(20), z.number().int().positive()])
    .describe("A Woolworths stockcode (items[].stockcode, e.g. '88436').");
const postcode = () => z.union([z.string().min(3).max(4), z.number().int().positive()]);
const page = () => z.number().int().min(1).max(300).optional().describe("Page (1-300), 36 items per page.");
const sort = () =>
  z.enum(SORTS).optional()
    .describe("relevance (default), price_asc, price_desc, unit_price_asc (price per kg / L / each, low to high) or name.");

export function registerWoolworthsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/woolworths/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_woolworths",
    `Search ${SITE} by keywords, with sort (relevance, price_asc, price_desc, unit_price_asc, name) and Woolworths' category counts. Returns country, currency, query, sort, suggested_term, ${LIST}. ${ONE}`,
    {
      query: z.string().min(1).max(200).describe("Keywords, as typed in the Woolworths search box, e.g. 'milk'."),
      page: page(),
      sort: sort(),
    },
    post("search"),
  );

  server.tool(
    "get_woolworths_product",
    `One product on ${SITE} by stockcode or product link, as its product page shows it: country, currency, requested_stockcode, ${ITEM}, description (plain text), weight_grams, category {department, aisle}, ingredients, allergens {contains, may_contain, statement}, lifestyle, nutrition {serving_size, servings_per_pack, rows [{name, per_serving, per_100}]}, country_of_origin {country, australian_ingredients_percent, label} (the Australian country-of-origin label), storage, warnings, directions, images, variants [{stockcode, name, size, price, in_stock}], notes. An unknown stockcode is a charged 404. ${ONE}`,
    {
      stockcode: z.union([z.string().min(1).max(20), z.number().int().positive()]).optional()
        .describe("A Woolworths stockcode (items[].stockcode, e.g. '88436'). Send this or url."),
      url: z.string().min(1).max(400).optional()
        .describe("Or a woolworths.com.au product link (https://www.woolworths.com.au/shop/productdetails/<stockcode>/<name>), instead of stockcode."),
    },
    post("product"),
  );

  server.tool(
    "get_woolworths_categories",
    `The category tree of ${SITE} as the site's navigation lists it, specials groups included: country, category_id, count, categories [{category_id (the input of get_woolworths_category), name, slug, level, parent_id, is_special, children [...]}], specials_types {type: category_id} (the types of get_woolworths_specials). With category_id: that category and its subcategories (an unknown id is a charged 404). ${ONE}`,
    {
      category_id: z.string().min(1).max(60).optional()
        .describe("A category id, e.g. '1_6E4F4E4': only that category and its subcategories. Without it: the whole tree."),
    },
    post("categories"),
  );

  server.tool(
    "get_woolworths_category",
    `One category's products on ${SITE} by category id, 36 per page, with sort. Returns country, currency, category_id, sort, ${LIST}. A category with no products is a charged 404. ${TWO}`,
    {
      category_id: z.string().min(1).max(60)
        .describe("A category id as get_woolworths_categories lists it (categories[].category_id, e.g. '1_6E4F4E4' Dairy, Eggs & Fridge; '1_223D9D6' Milk)."),
      page: page(),
      sort: sort(),
    },
    post("category"),
  );

  server.tool(
    "get_woolworths_specials",
    `One specials group on ${SITE}, 36 per page: half_price (Half Price), lower_shelf (Lower Shelf Price), buy_more_save_more (Buy More Save More: multi_buy), everyday_low (Everyday Low Price) or seasonal (Seasonal Price). Was prices and promotion texts are returned as shown by Woolworths. Returns country, currency, type, specials_group {category_id, name}, sort, ${LIST}. ${TWO}`,
    {
      type: z.enum(SPECIALS).optional()
        .describe("half_price (default), lower_shelf, buy_more_save_more, everyday_low or seasonal."),
      page: page(),
      sort: sort(),
    },
    post("specials"),
  );

  server.tool(
    "get_woolworths_suggestions",
    `The search suggestions ${SITE} shows for the start of a search: country, query, auto_corrected_term (the spelling Woolworths switched to, or null), count, suggestions. ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("The start of a search, as typed, e.g. 'tim t'."),
    },
    post("suggestions"),
  );

  server.tool(
    "find_woolworths_stores",
    `The Woolworths Australia supermarkets nearest an Australian postcode or suburb (up to 20), nearest to farthest, optionally only Click & Collect stores: country, postcode, suburb_match {suburb, state, postcode, latitude, longitude} (when a suburb was sent), facility, max, count, stores [{position, ${STORE_ROW}}]. An unknown suburb or a postcode with no store is a charged 404. ${ONE}`,
    {
      postcode: postcode().optional().describe("A 4-digit Australian postcode, e.g. '2000'. Send this or suburb."),
      suburb: z.string().min(2).max(60).optional()
        .describe("Or an Australian suburb name, e.g. 'Fremantle' (looked up to its postcode)."),
      max: z.number().int().min(1).max(20).optional().describe("How many stores (1-20, default 10)."),
      facility: z.enum(["click_and_collect"]).optional().describe("click_and_collect: only stores that offer Click & Collect."),
    },
    post("stores"),
  );

  server.tool(
    "get_woolworths_store",
    `One Woolworths Australia supermarket by store number: country, currency, ${STORE_ROW}. An unknown store number is a charged 404. ${ONE}`,
    {
      store_no: z.union([z.string().min(1).max(6), z.number().int().positive()])
        .describe("A Woolworths supermarket store number (find_woolworths_stores stores[].store_no, e.g. '8964')."),
    },
    post("store"),
  );

  server.tool(
    "get_woolworths_store_stock",
    `Whether one product on ${SITE} shows as available in the stores nearest a postcode or a point (up to 5, nearest to farthest), as the product page's "check other stores" shows it: country, stockcode, location {postcode, suburb, state, latitude, longitude}, in_stock_only, max, count, available_count, stores [{position, ${STORE_ROW}, in_store_available}], notes. in_store_available is yes / no: Woolworths shows no unit counts and no store prices here. 2 credits with latitude and longitude, 3 with a postcode (the postcode is looked up to its location). ${BILL} Allow a client timeout of at least 180 s.`,
    {
      stockcode: stockcode(),
      postcode: postcode().optional().describe("A 4-digit Australian postcode, e.g. '6160': stores near it. Send this or latitude and longitude."),
      latitude: z.number().min(-44).max(-9).optional().describe("Latitude, with longitude, instead of postcode, e.g. -32.0525."),
      longitude: z.number().min(112).max(154).optional().describe("Longitude, with latitude, e.g. 115.7609."),
      max: z.number().int().min(1).max(5).optional().describe("How many nearby stores (1-5, default 5)."),
      in_stock_only: z.boolean().optional().describe("true: only stores where the item shows as available."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_woolworths_reviews",
    `The reviews of one product on ${SITE} as its product page shows them, newest to oldest, 10 per page, with the rating summary: country, stockcode, rating {average, review_count, rating_count, distribution {5, 4, 3, 2, 1}}, total, page, page_size, max_page, count, has_more, reviews [{position, rating, body, created_at, syndicated (true when the review was collected by a brand and shared to Woolworths), collected_by (the brand that collected it)}], notes. Reviewer names are not returned. Most products have no reviews (total 0). An unknown stockcode is a charged 404. ${ONE}`,
    {
      stockcode: stockcode(),
      page: z.number().int().min(1).max(200).optional().describe("Page (1-200), 10 reviews per page, newest to oldest."),
    },
    post("reviews"),
  );
}
