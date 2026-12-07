import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/familydollar.ts: Family Dollar (familydollar.com), US only, USD. 1 credit per tool.
// Rules the backend enforces and zod here does not: search needs q unless deals is sent; product, online-stock,
// store-stock and reviews need one of item_id or url (not both); item_id is FD and digits (UPCs are not item numbers);
// store-stock needs store_id (a ZIP alone does not pick a store); weekly-ad needs store_number AND store_id of the same
// store; store needs url or slug (not both); min_price must not be above max_price. No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const SORTS = ["relevance", "price_low", "price_high", "newest", "rating"] as const;
const DEALS = ["sale", "clearance"] as const;
const MAX_PAGE = 200;
const PAGE_SIZE = 48;
const MAX_FILTERS = 10;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Family Dollar (familydollar.com, the US variety store chain), US only, prices in USD.";
const MARKET = "market {country (us), language (en), currency (USD), locale}";
const PRICES =
  "Prices are Family Dollar's online prices as its site shows them, from one national online price list; in-store prices can differ (get_familydollar_store_stock returns the price the product page received for a chosen store). During a sale list_price and sale_price are both returned exactly as Family Dollar gives them. case_price is Family Dollar's own price of case_pack units and minimum_quantity its order minimum (null when the site gives 0, never computed).";
const ONLINE =
  "Most Family Dollar items show out of stock online: that is the online inventory only, and a store's own stock differs (get_familydollar_store_stock gives a store's units).";
const ITEM =
  "position, item_id, name, brand, url, image, price, list_price, sale_price, deals, unit_price_text, case_price, case_pack, minimum_quantity, rating, review_count, online_availability, in_stock_online, in_store_only, clearance, new, snap_eligible, upcs, categories";
const LIST = `${MARKET}, category, deals, page, page_size, total, total_pages, count, sort, filters_applied [{facet, label, count}], resolved_filters [{facet, requested, id, label, other_spellings}], price_range, items [{${ITEM}}], facets [{key, name, multi_select, values [{id, label, count}]}] (send an id back in filters), notes`;
const SLOW = "Answers take about 15 to 30 s; allow a client timeout of 180 s.";

const itemId = z.string().min(6).max(24).optional()
  .describe("A Family Dollar item number: items[].item_id of search_familydollar or get_familydollar_category (FD and digits, the end of a product link), e.g. FD3000628. UPCs are not item numbers. Send item_id or url.");
const itemUrl = z.string().min(10).max(1000).optional()
  .describe("Or a familydollar.com product link (items[].url), e.g. https://www.familydollar.com/sparkle-paper-towel-white-6-double-rolls/FD3000628.");
const categoryRef = z.union([z.string().min(1).max(600), z.number().int().positive()]);
const storeId = z.union([z.string().min(3).max(10), z.number().int().positive()]);
const zip = z.union([z.string().min(5).max(10), z.number().int().positive()]);

const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.number().int().min(1).max(PAGE_SIZE).optional()
    .describe(`Items per page, 1-${PAGE_SIZE} (default ${PAGE_SIZE}, the site's own page size).`),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), price_low, price_high, newest or rating (highest average rating first): Family Dollar's sort menu."),
  deals: z.enum(DEALS).optional()
    .describe("sale or clearance: only the items Family Dollar's Deals filter marks Sale or Clearance."),
  filters: z.array(z.string().min(1).max(12)).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} refinement ids exactly as an earlier answer gives them in facets[].values[].id (price point, material, age, ...); several are combined.`),
  brand: z.string().min(1).max(80).optional()
    .describe("Only this brand, as Family Dollar writes it (the Brand facet's labels), e.g. Bounty."),
  price_point: z.union([z.number().positive(), z.string().min(1).max(10)]).optional()
    .describe("Only items at this price, as Family Dollar's Price facet lists it, e.g. 1.25."),
  rating: z.number().int().min(1).max(4).optional()
    .describe("Only items rated this many stars and up (1-4, Family Dollar's rating filter)."),
  in_store_only: z.boolean().optional().describe("Only items Family Dollar sells in stores only."),
  min_price: z.number().min(0).optional().describe("Lowest price (USD)."),
  max_price: z.number().min(0).optional().describe("Highest price (USD)."),
};

export function registerFamilydollarTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/familydollar/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_familydollar",
    `Family Dollar's product search on ${SITE} Keywords, sorted (relevance, price, newest, rating), filtered (category, deals sale or clearance, brand, price point, rating, in-store only, price range, any facet value) and paged (48 per page). Returns query, corrected_query, ${LIST}. ${PRICES} ${ONLINE} ${ONE}`,
    {
      q: z.string().min(1).max(200).optional()
        .describe("Keywords, e.g. paper towels. Required unless deals is sent (deals alone lists every sale or clearance item)."),
      category: categoryRef.optional()
        .describe("Only items in this category: categories[].dimension_id of get_familydollar_categories or a Category facet value id, e.g. 2434039999."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_familydollar_category",
    `One Family Dollar category listing on ${SITE} sorted, filtered and paged like search_familydollar (48 per page). Clearance is a category. Returns category_id, query, ${LIST}. ${PRICES} ${ONLINE} An unknown category is a charged 404. ${ONE}`,
    {
      category: categoryRef
        .describe("A Family Dollar category: categories[].dimension_id (e.g. 2434039999, Laundry Care), categories[].id (e.g. fd-laundry-care) of get_familydollar_categories, or a familydollar.com category link."),
      q: z.string().min(1).max(200).optional().describe("Keywords inside the category."),
      ...listShape,
    },
    post("category"),
  );

  server.tool(
    "get_familydollar_categories",
    `Family Dollar's category tree on ${SITE} Without category: the departments with every sub-category; with category: that category's sub-categories. Returns ${MARKET}, category {id, name, dimension_id, url}, parents, count, total_categories, categories [{id, name, dimension_id, url, route, children [...]}], notes. dimension_id is the input of get_familydollar_category and of search_familydollar's category filter. An unknown category is a charged 404. ${ONE}`,
    {
      category: categoryRef.optional()
        .describe("One category (dimension_id, id or a familydollar.com category link), e.g. fd-household: its sub-categories. Leave empty for the departments."),
    },
    post("categories"),
  );

  server.tool(
    "get_familydollar_product",
    `One Family Dollar item by item number or link on ${SITE} Returns ${MARKET}, requested_item_id, item_id, name, brand, url, image, images, description, long_description, price, list_price, sale_price, on_sale, deals, unit_price_text, case_price, case_pack, minimum_quantity, not_for_individual_sale, upcs, rating, review_count, in_store_only, store_pickup_eligible, shippable, online_only, order_limit, clearance, new, snap_eligible, online_stock {status, in_stock, units, orderable_units}, specifications [{name, value}] (dimensions, weight, ...), categories [{id, name, dimension_id, url}], currency, notes. ${PRICES} ${ONLINE} rating and review_count are Family Dollar's own counts; upcs are listed as Family Dollar gives them (zero-padded). An unknown item is a charged 404. ${ONE}`,
    { item_id: itemId, url: itemUrl },
    post("product"),
  );

  server.tool(
    "get_familydollar_online_stock",
    `Family Dollar's online stock answer for one item on ${SITE} Returns ${MARKET}, item_id, status (IN_STOCK, OUT_OF_STOCK, ...), in_stock, units, orderable_units, notes. Online inventory only, as given: ${ONLINE} An unknown item is a charged 404. ${ONE}`,
    { item_id: itemId, url: itemUrl },
    post("online-stock"),
  );

  server.tool(
    "get_familydollar_store_stock",
    `Units of one Family Dollar item at one store, as Family Dollar's product page reports them for the store chosen, on ${SITE} Two steps: get_familydollar_stores (a ZIP) or get_familydollar_store gives the store_id; send it here with the item. Returns ${MARKET}, item_id, item {name, url, online_price}, store {store_id, units (units on hand), status (AVAILABLE, LIMITED_STOCK, OUT_OF_STOCK, as Family Dollar gives it), in_stock, unit_size}, store_price {list_price, promo_price} (the price the page received for the store, as given; promo_price null when there is none), nearby_stores, ship_to_store {dc_number, available, units, cases, case_size, eta} (shipping to the store from the distribution centre Family Dollar names), delivery {dc_number, available, units, cases, case_size, eta, express_eta, back_order}, delivery_centers [same], notes. Units are those shown at the time of the request. An unknown item or store is a charged 404. ${SLOW} ${ONE}`,
    {
      item_id: itemId,
      url: itemUrl,
      store_id: storeId
        .describe("A Family Dollar store id: stores[].store_id of get_familydollar_stores or store.store_id of get_familydollar_store, e.g. 23635. Required: a ZIP alone does not pick a store."),
      zip: zip.optional().describe("Optional: the store's ZIP, sent along with the store as Family Dollar's own store picker does."),
      state: z.string().length(2).optional()
        .describe("Optional: the store's two-letter state, sent along with the store as Family Dollar's own store picker does."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_familydollar_stores",
    `The Family Dollar stores near a US ZIP, as Family Dollar's store finder lists them (12 nearest), on ${SITE} Returns ${MARKET}, zip, total, count, stores [{position, store_id, store_number, name, address {line1, line2, city, state, zip, country}, phone, latitude, longitude, distance_miles, closed, timezone, hours [{day, open, close, closed}], holiday_hours, amenities, services {ebt, wic, atm, propane, ice, refrigerated_frozen, bill_pay, helium, water_machine, guest_wifi, adult_beverages, tobacco}, store_pickup, pickup_and_delivery, slug, url}], notes. Phones are the stores' public business numbers; services are Family Dollar's own store flags. store_id goes to get_familydollar_store_stock, store_number and store_id together to get_familydollar_weekly_ad, slug to get_familydollar_store. ${SLOW} ${ONE}`,
    {
      zip: zip.describe("A US ZIP code, e.g. 79603. Required."),
    },
    post("stores"),
  );

  server.tool(
    "get_familydollar_store",
    `Family Dollar's store directory by link or slug on ${SITE} A state (level state: name, slug, cities [{name, slug, url, store_count}]), a city (level city: name, slug, stores [...]) or a store page (level store: store {store_id, store_number, name, address, phone, latitude, longitude, closed, timezone, hours, holiday_hours, amenities, services, store_pickup, pickup_and_delivery, slug, url, nearby_stores [{store_number, address, closed, slug, url}]}). Returns ${MARKET}, slug, level, and the block for that level, notes. Phones are the stores' public business numbers. An unknown page is a charged 404. ${ONE}`,
    {
      url: z.string().min(10).max(400).optional()
        .describe("A Family Dollar store directory page: a state, a city or a store (stores[].url), e.g. https://locations.familydollar.com/tx/abilene/866-grape-street. Send url or slug, not both."),
      slug: z.string().min(2).max(300).optional()
        .describe("Instead of url: tx (a state: its cities), tx/abilene (a city: its stores) or tx/abilene/866-grape-street (a store, stores[].slug)."),
    },
    post("store"),
  );

  server.tool(
    "get_familydollar_reviews",
    `The newest reviews of one Family Dollar item as its product page shows them (up to 8, newest first; no other page, sort or star filter) on ${SITE} Returns ${MARKET}, item_id, item {name, url}, rating, review_count, rating_breakdown [{stars, count}], recommended_count, not_recommended_count, total (English reviews with text), count, sort, reviews [{id, rating, rating_range, title, text, date, recommended, syndicated, syndication_source, badges, secondary_ratings [{name, value, range}], helpful_votes, unhelpful_votes, has_photos, responses [{text, date}]}], notes. rating, review_count and rating_breakdown cover every rating (ratings without text included), so review_count can exceed total. No reviewer names, locations or photos. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    { item_id: itemId, url: itemUrl },
    post("reviews"),
  );

  server.tool(
    "get_familydollar_coupons",
    `Family Dollar's digital coupons as its coupon page lists them to a visitor who is not signed in, on ${SITE} Returns ${MARKET}, category, query, total (the number Family Dollar lists), count, coupons [{id, offer, brand, description, terms, categories, offer_type, state, available_from, available_until, redeemable_from, expires, retailer_exclusive, badges, image}], notes. Offer, description and terms are Family Dollar's own text and dates are as given; coupons are clipped in Family Dollar's own app or site. category and q narrow the list. ${SLOW} ${ONE}`,
    {
      category: z.string().min(2).max(80).optional()
        .describe("Only coupons in this Family Dollar department, as coupons[].categories gives it, e.g. fd-household, fd-beauty or STOREWIDE."),
      q: z.string().min(1).max(100).optional().describe("Only coupons whose offer, brand or description contains this text."),
    },
    post("coupons"),
  );

  server.tool(
    "get_familydollar_weekly_ad",
    `The weekly ad Family Dollar shows for one store on ${SITE} Needs the store's store_number and store_id (both from get_familydollar_stores or get_familydollar_store). Returns ${MARKET}, store_number, store {store_number, address, city, state, zip}, flyers [{id, name, type, valid_from, valid_to}], ad (the flyer shown), count, items [{name, brand, pre_price_text, price_text, post_price_text, sale_story, description, disclaimer, valid_from, valid_to, categories, in_store_only, page}], notes. Text exactly as the ad prints it (a description can carry the ad's own "Reg. Price" text). Weekly ad prices are regional: the same item can be advertised differently for stores in other areas. An unknown store is a charged 404. ${SLOW} ${ONE}`,
    {
      store_number: z.union([z.string().min(1).max(8), z.number().int().positive()])
        .describe("A Family Dollar store number: stores[].store_number of get_familydollar_stores, e.g. 1722."),
      store_id: storeId.describe("The same store's id: stores[].store_id, e.g. 21722. The weekly ad page needs both."),
      zip: zip.optional().describe("Optional: the store's ZIP."),
      state: z.string().length(2).optional().describe("Optional: the store's two-letter state."),
    },
    post("weekly-ad"),
  );
}
