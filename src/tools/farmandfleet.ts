import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/farmandfleet.ts: Blain's Farm & Fleet (farmandfleet.com, one US store; stores in WI,
// IL, IA and MI), US only, USD. 2 credits per tool. Rules the backend enforces and zod here does not: category needs
// exactly one of slug or url; product needs one of blain_number or url; store_stock needs store plus exactly one of
// blain_number / url or query (sort, page and filters only with query); stores takes max_stores only with zip; zip must
// be a known US ZIP code. filters are {facet param: value or [values]}, params as an answer's facets[].param gives them
// (lower case, e.g. brand, offer_category, price_range), at most 10 params and 20 values each; a value is the plain text
// facets[].options[].value shows and may not hold a comma followed directly by a character (send two values). On deals,
// offer_category in filters is the same thing as offer. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["best_match", "best_sellers", "highest_rated", "name_asc", "price_asc", "price_desc"] as const;
const OFFERS = ["clearance", "on_sale", "rewards_offer", "special_offer", "free_shipping"] as const;

const TWO = "2 credits. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Blain's Farm & Fleet (farmandfleet.com, one US store; prices in USD; stores in WI, IL, IA and MI).";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "Prices are as shown by Blain's Farm & Fleet: current_price and price_text the price the page shows today, regular_price its regular price, original_price the was price it shows next to a sale price, savings_text and price_label its own words (e.g. Today's Price, Sale, Clearance). When the page hides a price (price_hidden, with price_hidden_text such as See Lower Price in Cart), map_safe_price is the price the page does show and every other price field is null. promo_price comes with the page's own promo_start and promo_end. Scavio computes no saving.";
const ITEM =
  "blain_number, name, brand, mfg_item_number, upc, url, image, current_price, regular_price, price_text, price_prefix, price_label, original_price, savings_text, low_price, high_price, price_hidden, price_hidden_text, map_safe_price, clearance, on_sale, promo_price, promo_start, promo_end, promotion, flag_text, bogo_text, shipping_message, new, best_seller, highest_rated, sponsored, sold_out, rating, review_count, options_available, colors, online_units, qty_max";
const GRID = `sort, page, page_size (60), total, total_pages, has_more, count, redirected_to, list_name, heading, did_you_mean, filters [{param, values}], items [{${ITEM}}], facets [{param, name, type, options [{value, label, count, selected}]}], sorts [{sort, label, selected}], notes. total is the site's own count; online_units is Blain's own exact count of units it can ship online for the item, never derived by Scavio. facets are the site's own filters with their counts (brand, current offers, size, price range, color, rating, category and more, as the page offers them); best_seller, highest_rated, new, clearance, on_sale and sponsored are the site's own flags. A keyword the site sends to a category page answers that page's items with the requested sort, page and filters, and redirected_to names it`;
const FAST = "Usually answers in 2 to 6 s.";

const country = z.enum(["us"]).optional()
  .describe("us (default): Blain's Farm & Fleet (farmandfleet.com, one US store), prices in USD. No other market is offered.");
const filterText = z.string().min(1).max(120);
const filterValue = z.union([filterText, z.array(filterText).min(1).max(20)]);
const blainNumber = z.string().regex(/^\d{3,9}$/).optional()
  .describe("The item's Blain number, digits only (items[].blain_number of a grid, variants[].blain_number of get_farmandfleet_product), e.g. 725537: every size or color has its own. Send blain_number or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.farmandfleet.com/products/725537-the-original-muck-boot-company-mens-mid-chore-waterproof-insulated-rubber-boots.html (a group link g-<number> answers the item the site shows, with the group in variants).");

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("best_match (default: the page's own order), best_sellers, highest_rated, name_asc, price_asc or price_desc (the site's six sorts)."),
  page: z.number().int().min(1).max(200).optional()
    .describe("Page, 1-200, 60 items a page (default 1). A page past the last answers an empty page with a note."),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The site\'s own filters: an answer\'s facets[].param (e.g. brand, offer_category, price_range, size, color, avg_rating) to one facets[].options[].value or an array of up to 20 values, at most 10 params, e.g. {"brand": ["The Original Muck Boot Company"]} or {"offer_category": "On Sale", "brand": "Royal Canin"}. Values are the plain text options[].value shows (e.g. Brown Rice, Chicken); a value with a comma directly followed by a character is two values, send them as two. Several values of one facet match any of them. A value the page does not apply is reported in notes.'),
};

export function registerFarmandfleetTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/farmandfleet/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_farmandfleet",
    `Keyword search on ${SITE} 60 items a page, the site's six sorts and its own filters with counts. Returns ${ECHO}, query, ${GRID}. ${PRICES} Send a blain_number to get_farmandfleet_product, or to get_farmandfleet_store_stock for the units and aisle at a store. ${FAST} ${TWO}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. muck boots. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_farmandfleet_category",
    `The items of one category page (/<slug>/) on ${SITE} Same 60 a page, sorts, filters and online units as search_farmandfleet. Returns ${ECHO}, slug, url, ${GRID}. ${PRICES} A slug without a page is a charged 404. ${FAST} ${TWO}`,
    {
      slug: z.string().min(1).max(100).optional()
        .describe("A category page's slug as the site links it (/<slug>/), e.g. dog-food, chainsaws or work-boots. Send slug or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.farmandfleet.com/dog-food/ (its sort, page and filters are kept unless you send your own)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_farmandfleet_deals",
    `The site's Today's Deals page by its own Current Offers (clearance, on sale, rewards offer, special offer, free shipping) on ${SITE} Same 60 a page, sorts, filters and online units as search_farmandfleet. Returns ${ECHO}, offers, ${GRID}. Rewards Offer prices and offers are for members of the site's rewards program. ${PRICES} ${FAST} ${TWO}`,
    {
      offer: z.union([z.enum(OFFERS), z.array(z.enum(OFFERS)).min(1).max(5)]).optional()
        .describe("clearance, on_sale, rewards_offer, special_offer or free_shipping, or an array of them (items in any of them). Default: all five, as the site's own Today's Deals link."),
      ...gridFields,
    },
    post("deals"),
  );

  server.tool(
    "get_farmandfleet_product",
    `One item as its page shows it on ${SITE} Returns ${ECHO}, requested, blain_number, name, brand, mfg_item_number, gtin13, url, group_url, department, image, images, features, key_attributes, specifications, warranty, current_price, regular_price, price_text, price_prefix, price_label, original_price, savings_text, selling_price, price_hidden, price_hidden_text, map_safe_price, clearance, on_sale, promotions [{title, text, rewards_offer, bogo}], online_units, online_status, ship_message, sold_out, coming_soon, available_online, pickup_available, local_delivery_available, incoming_stock, qty_min, qty_max, order_by_date, arrival_date, prop65_warning, rating, review_count, reviews [{date, rating, title, text}], popularity {orders_past_week, carts_past_day, shown}, variant_selectors, variants [{blain_number, options, url, requested}], notes. online_units is Blain's own exact online figure and online_status its own words. Each size or color is its own item with its own Blain number (variants). reviews are up to the 10 newest the page carries, with no paging (older reviews are not offered); reviewer names are never returned. popularity is the site's own figures exactly as the page shows them (e.g. 10+ purchased this week, 5+ in carts now): display values, not sales figures, never derived or totalled by Scavio; null when the page shows none. incoming_stock is the site's own list of units on the way with their delay in days, as given (no date is computed). ${PRICES} Units at a store and the aisle: get_farmandfleet_store_stock. An unknown Blain number is a charged 404. ${FAST} ${TWO}`,
    { blain_number: blainNumber, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_farmandfleet_store_stock",
    `Blain's own exact units of one item (or of a search's items) at one store, with the aisle, on ${SITE} Send store with blain_number or url (one item), or store with query (a search's items; sort, page and filters as in search_farmandfleet). For an item returns country (us), currency (USD), requested, store_number, store {store_number, name, sub_name, address, address2, city, state, postal_code, phone, auto_center_phone, hours [{days, hours}], auto_center_hours, coming_soon, url}, product {blain_number, name, brand, mfg_item_number, gtin13, url, current_price, regular_price, price_text, price_label, original_price, price_hidden, map_safe_price, clearance, on_sale, store_units, store_pickup_units, aisle, not_carried_in_store, nearest_in_stock, incoming_stock, online_units, online_status, pickup_available, local_delivery_available, sold_out, coming_soon, order_by_date, arrival_date, variants}, notes. For a query: query, store_number, store and the search answer (${GRID}), whose items also carry store_units, store_pickup_units and aisle. store_units is Blain's own exact count of units on hand at the store, store_pickup_units its own count of the store's units offered for pickup and local delivery: Blain's figures exactly as given, never derived or totalled by Scavio. not_carried_in_store is the site's own flag; nearest_in_stock is the store the page names when this one has none; incoming_stock is the site's own list of units on the way with their delay in days (no date is computed). Phones are the store's published phones. ${PRICES} An unknown store number or Blain number is a charged 404. ${FAST} ${TWO}`,
    {
      store: z.string().regex(/^\d{1,3}$/)
        .describe("A store number (stores[].store_number of get_farmandfleet_stores), e.g. 22 for Madison, WI. Required."),
      blain_number: blainNumber,
      url: productUrl,
      query: z.string().min(1).max(100).optional()
        .describe("Or keywords, e.g. muck boots: a search's items with their units and aisle at the store. Send blain_number / url or query, not both."),
      ...gridFields,
    },
    post("store-stock"),
  );

  server.tool(
    "get_farmandfleet_stores",
    `Every Blain's Farm & Fleet store as the site lists it, by state or nearest first from a US ZIP code, on ${SITE} Returns ${ECHO}, state, zip, count, stores [{store_number, name, address, city, state, postal_code, latitude, longitude, phone, url, distance_miles}], hours [{day, opens, closes}], notes. phone is the store's published phone; hours are the weekly hours the store list gives (a store's own hours and its auto center's: get_farmandfleet_store_stock). distance_miles (with zip) is the straight-line distance from the ZIP's center, computed by Scavio. Send store_number to get_farmandfleet_store_stock. ${FAST} ${TWO}`,
    {
      state: z.string().regex(/^[A-Za-z]{2}$/).optional().describe("Only stores in this state: WI, IL, IA or MI."),
      zip: z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/).optional()
        .describe("A 5-digit US ZIP code, e.g. 53716: stores nearest first, with their distance."),
      max_stores: z.number().int().min(1).max(50).optional()
        .describe("With zip: how many of the nearest stores, 1 to 50 (default 10)."),
      country,
    },
    post("stores"),
  );
}
