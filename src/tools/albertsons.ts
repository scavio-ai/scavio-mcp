import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/albertsons.ts: the Albertsons Companies grocery banners (Safeway, Vons, Pavilions,
// Albertsons, Jewel-Osco, ACME Markets, Shaw's, Star Market, Tom Thumb, Randalls, Carrs, Haggen), US only, USD, one
// banner per request (`banner`, default safeway). 1 credit per tool. Rules the backend enforces and zod here does not:
// product needs product_id or url (if both, the same product); department needs department or url (not both) and a
// store_id unless the link carries loc=; a banner that contradicts a link's site is a 400; weekly_ad refuses store_id.
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const BANNERS = [
  "safeway", "vons", "pavilions", "albertsons", "jewelosco", "acmemarkets",
  "shaws", "starmarket", "tomthumb", "randalls", "carrsqc", "haggen",
] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE =
  "the Albertsons Companies grocery banners (Safeway, Vons, Pavilions, Albertsons, Jewel-Osco, ACME Markets, Shaw's, Star Market, Tom Thumb, Randalls, Carrs, Haggen), one banner per call, US only, prices in USD.";
const ECHO = "retailer, banner, site, country (us), currency (USD)";
const PRICES =
  "Prices are the store's prices in USD as the banner's site shows them to a visitor who is not signed in: price (the price shown), regular_price, unit prices, and promo with the promotion exactly as shown (its label such as Club Card Price, Member Price or Sale Price, the amount its text shows, the text verbatim, its end date). Scavio computes no discount or saving. available is false, with every price null, where the store does not sell the product.";
const ITEM =
  "product_id, upc, name, store_id, available, in_stock, price, regular_price, unit_price, regular_unit_price, unit, sold_by_weight, estimated_weight, estimate_text, size, promo {label, price, per, text, ends_at}, new_low_price, badges, labels, variant_text, aisle {location, department, aisle, shelf, department_id, aisle_id, shelf_id}, inventory {delivery_units, pickup_units, in_store_units} (the units the site shows at that store), channels {pickup, delivery, in_store, shipping}, snap_eligible, max_purchase_qty, contains_alcohol, rating {average, count}, image";
const NO_SEARCH = "Keyword search and the deals listings are not offered for these banners.";
const FAST = "Answers usually take 3 to 25 s. Allow a client timeout of 180 s.";
const SLOW = "Answers usually take 15 to 60 s. Allow a client timeout of 180 s.";

const banner = z.enum(BANNERS).optional()
  .describe("The banner (its own site): safeway (default), vons, pavilions, albertsons, jewelosco (Jewel-Osco), acmemarkets (ACME Markets), shaws (Shaw's), starmarket (Star Market), tomthumb (Tom Thumb), randalls, carrsqc (Carrs) or haggen.");
const storeId = z.union([z.string().min(1).max(8), z.number().int().positive()]);

export function registerAlbertsonsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/albertsons/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_albertsons_product",
    `One product by product id or link from ${SITE} It answers for the banner's default store: the product page does not take a store, so prices, stock and aisle are those of the store in store_id (price_scope banner_default_store); for another store's prices use get_albertsons_department with that store_id. Returns ${ECHO}, requested_product_id, price_scope, ${ITEM}, url, images, claims_and_allergens, ingredients, directions, warnings, manufacturer, nutrition [{servings_per_container, serving_size, calories, nutrients [{name, amount, unit, daily_value_pct, sub}]}], rating {average, count, histogram}, reviews_total, reviews (the first page: rating, title, text, date, verified_buyer, helpful_votes, from_banner; never reviewer names or places), notes. ${PRICES} A product the banner's default store does not list is a charged 404. ${FAST} ${ONE}`,
    {
      product_id: z.union([z.string().min(6).max(14), z.number().int().positive()]).optional()
        .describe("A product id (digits, e.g. 960536091: items[].product_id of get_albertsons_department). The same id works on every banner. Send product_id or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or a product link on a banner's site, e.g. https://www.safeway.com/shop/pd/oatly-full-fat-oatmilk-64-oz/960536091 (the banner is read from the link)."),
      banner,
    },
    post("product"),
  );

  server.tool(
    "get_albertsons_department",
    `One department for one store (store_id from get_albertsons_stores) of ${SITE} Returns the department page's own product carousels at that store's prices and stock (up to 14 products each, with the carousel's own total; no paging) and the department's aisles with their ids: ${ECHO}, store_id, department {department_id, name, department}, subcategories [{name, category_id, aisle}], count, carousels [{title, total, count, items [{${ITEM}}]}], notes. ${PRICES} An unknown department is a charged 404. ${NO_SEARCH} ${FAST} ${ONE}`,
    {
      department: z.string().min(2).max(120).optional()
        .describe("A department as get_albertsons_categories gives it (departments[].department, e.g. breakfast-cereal). Send department or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or a department link, e.g. https://www.safeway.com/shop/mf/aisles/breakfast-cereal?loc=1635 (the banner is read from the link; loc= is the store)."),
      store_id: storeId.optional()
        .describe("The store whose prices and stock to show (digits, e.g. 3132: stores[].store_id of get_albertsons_stores). Required unless the link carries loc=."),
      banner,
    },
    post("department"),
  );

  server.tool(
    "get_albertsons_categories",
    `The departments of ${SITE} Returns ${ECHO}, store_id, count, departments [{department_id, name, department, aisles [{name, aisle}]}] (send department to get_albertsons_department), notes. department_id is given with a store_id (the store's departments page); without one it is null. ${FAST} ${ONE}`,
    {
      banner,
      store_id: storeId.optional()
        .describe("Optional store id (digits, e.g. 2053: stores[].store_id of get_albertsons_stores); with it each department carries its department_id."),
    },
    post("categories"),
  );

  server.tool(
    "get_albertsons_stores",
    `Grocery stores near a US ZIP for one banner of ${SITE} As the banner's store locator lists them (nearest first; pharmacies, store departments and fuel partners are left out). Returns ${ECHO}, zip, count, stores [{store_id, name, location_name, address {street, city, state, zip}, phone (business line), distance_miles, latitude, longitude, timezone, division, closed, hours {week, holiday}, services, pharmacy, url}], notes. store_id is the id get_albertsons_department and get_albertsons_categories take. A ZIP without stores is an empty list (charged), not an error. ${FAST} ${ONE}`,
    {
      zip: z.string().length(5).describe("A 5-digit US ZIP code, e.g. 94611. Required."),
      banner,
    },
    post("stores"),
  );

  server.tool(
    "get_albertsons_weekly_ad",
    `The current weekly ad for one banner of ${SITE} It answers for the banner's default store and its division: the weekly ad page does not take a store, so store_id is refused (400, not charged). Returns ${ECHO}, store {store_id, name, address, division}, count, publications [{name, display_name, type, valid_from, valid_to, count, items [{name, brand, description, pre_price_text, price_text, post_price_text, sale_story, disclaimer, valid_from, valid_to, categories, in_store_only, page, image}]}] (the publication the page opens), other_publications [{name, display_name, type, valid_from, valid_to}], notes. Items are as the ad shows them: pre_price_text, price_text and post_price_text together read as the ad's price line; sale_story is the ad's own deal line; promo labels are the site's own text. Scavio computes no discount or saving. ${SLOW} ${ONE}`,
    {
      banner,
    },
    post("weekly-ad"),
  );

  server.tool(
    "get_albertsons_suggestions",
    `Search box suggestions for what a shopper has typed, from one banner of ${SITE} In the box's own order. Returns ${ECHO}, query, count, suggestions [{text, department, brand}] (department and brand are the box's own hints where it shows them), notes. ${NO_SEARCH} ${SLOW} ${ONE}`,
    {
      query: z.string().min(2).max(50)
        .describe("What a shopper has typed so far, 2 to 50 letters, digits, spaces or common punctuation, e.g. chees. Required."),
      banner,
    },
    post("suggestions"),
  );
}
