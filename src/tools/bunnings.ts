import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/bunnings.ts (Bunnings, Australia and New Zealand's largest home improvement and
// hardware chain: bunnings.com.au, AUD, and bunnings.co.nz, NZD). 1 credit on every tool; stock 1 per store answered.
// Rules the backend enforces and zod here does not: product, stock and reviews take item_number or url; store takes
// store_id or url (one of them); specials takes category or query (one of them, and not a department path); stores
// takes latitude and longitude together. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "Bunnings (bunnings.com.au and bunnings.co.nz, Australia and New Zealand's largest home improvement and hardware chain; country au, AUD, default, or nz, NZD)";
const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit (credits_used is what was charged). ${BILL} Allow a client timeout of at least 120 s.`;
const SLOW = `1 credit (credits_used is what was charged). ${BILL} A slow page (about 15-50 s): allow a client timeout of at least 180 s.`;
const STORE =
  "Prices follow the store's pricing region and stock the store: with store_id the answer is that store's, without it the store Bunnings picks for a new visitor (6400 Mentone in Australia, 9489 Lyall Bay in New Zealand); store {store_id, name, pricing_region, state, requested} says which.";
const ROW =
  "item_number, title, brand, brand_slug, price, currency, unit, unit_price {value, per, measure_quantity}, offers (Bunnings' promotion labels, verbatim), campaign {code, starts_at, ends_at, onepass_exclusive}, rating, rating_count, sponsored, bestseller, new_arrival, availability, variant_count, category, url, image";
const LIST = `page, page_size (36), sort, filters_applied, total, total_pages, has_more, count, items [{position, ${ROW}}], facets {brands, offers, availability, store_fulfilment, categories}, store, market, notes`;
const NO_WAS =
  "Bunnings shows no was price: price is the store's price, and offers are Bunnings' own labels as shown (no saving is computed).";
const NOT_BUILT =
  "Not offered: questions and answers (Bunnings has none), the printed catalogue, trade (PowerPass) prices, was prices.";

const SORTS = ["relevance", "price_asc", "price_desc", "rating_desc", "rating_asc", "name_asc", "name_desc", "newest", "oldest"] as const;

const country = () =>
  z.enum(["au", "nz"]).optional()
    .describe("au (bunnings.com.au, AUD, default) or nz (bunnings.co.nz, NZD). A Bunnings link sets it.");
const storeId = () =>
  z.union([z.string().max(8), z.number().int()]).optional()
    .describe("A Bunnings store code (find_bunnings_stores stores[].store_id, e.g. '6400' Mentone, '2435' Joondalup, '9531' Queenstown). Prices are that store's pricing region; stock is that store's. Default: the store Bunnings picks for a new visitor (6400 in Australia, 9489 in New Zealand).");
const itemNumber = () =>
  z.union([z.string().max(12), z.number().int()]).optional()
    .describe("A Bunnings item number (I/N, items[].item_number, e.g. '0299323'). Send it as a string: leading zeros count. Send this or url.");
const productUrl = () =>
  z.string().min(10).max(2000).optional()
    .describe("Or a bunnings.com.au or bunnings.co.nz product link, instead of item_number (sets country).");
const listing = () => ({
  page: z.number().int().min(1).max(100).optional().describe("Page, 1-100 (default 1); 36 products a page."),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), price_asc, price_desc, rating_desc, rating_asc, name_asc, name_desc, newest or oldest."),
  store_id: storeId(),
  country: country(),
});
const brandFilter = () =>
  z.string().max(80).optional().describe("Products of this brand (facets.brands[].value, e.g. 'Ozito').");
const offerFilter = () =>
  z.string().max(80).optional()
    .describe("Products carrying this Bunnings promotion label (facets.offers[].value, e.g. 'Redemption Offer').");

export function registerBunningsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/bunnings/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_bunnings",
    `Search the products of ${SITE} by keywords, with paging, nine sorts and the site's brand and offer filters. A term Bunnings sends to a category or brand page is read at that page with the paging, sort and filters asked (redirected_to says where). ${STORE} Returns query, redirected_to, ${LIST}. ${NO_WAS} ${NOT_BUILT} ${ONE}`,
    {
      query: z.string().min(1).max(150).describe("Keywords, e.g. 'cordless drill'."),
      ...listing(),
      brand: brandFilter(),
      offer: offerFilter(),
    },
    post("search"),
  );

  server.tool(
    "get_bunnings_product",
    `One product of ${SITE} by item number or link: item_number, name, brand, brand_slug, manufacturer, model_number, model_name, url, images, breadcrumb, unit, rating, review_count, offers, highlights, specs [{name, value}], manuals, warranty, flags, price, price_text, price_type, currency, unit_price, store, stock {in_store_units (exact), in_store_status, aisle_bay [{aisle, bay}], stock_panel_location, click_and_collect_available, click_and_collect_units, delivery_available, drive_and_collect}, variants [{item_number, values, colour, store_stock_status, url}], tints, market, notes. ${STORE} ${NO_WAS} An unknown item or store is a charged 404. ${ONE}`,
    {
      item_number: itemNumber(),
      url: productUrl(),
      store_id: storeId(),
      country: country(),
    },
    post("product"),
  );

  server.tool(
    "get_bunnings_stock",
    `One product at up to 10 Bunnings stores of one market, from ${SITE}. Per store, in the order sent: store_id, found, name, pricing_region, state, price, price_text, currency, unit_price, in_store_units (exact), in_store_status, aisle_bay, click_and_collect_available, click_and_collect_units, delivery_available (an unknown store code: found false). Returns item_number, name, count, in_stock_count, stores, market, notes. 1 credit per store answered (a store Bunnings did not answer for is not charged); credits_used is what was charged. An unknown item is a charged 404 (1 credit). ${BILL} Allow a client timeout of at least 180 s.`,
    {
      item_number: itemNumber(),
      url: productUrl(),
      store_ids: z.union([z.array(z.union([z.string().max(8), z.number().int()])).min(1).max(10), z.string().max(80)])
        .describe("1-10 store codes of one market, a list or comma-separated, e.g. ['6400', '2435', '2325']."),
      country: country(),
    },
    post("stock"),
  );

  server.tool(
    "get_bunnings_category",
    `Browse one category of ${SITE} by path (from get_bunnings_categories) with paging, sorts and the brand and offer filters. Returns category {name, code, level, path, url, breadcrumb}, is_department, children (its sub-categories), ${LIST}. A department (a top-level path such as /tools) has no product list on Bunnings: the answer lists its children and no items. ${STORE} An unknown path is a charged 404. ${ONE}`,
    {
      category: z.string().min(1).max(400)
        .describe("A category path from get_bunnings_categories (e.g. '/tools/power-tools/drills') or a Bunnings category link."),
      ...listing(),
      brand: brandFilter(),
      offer: offerFilter(),
    },
    post("category"),
  );

  server.tool(
    "get_bunnings_categories",
    `The department menu of ${SITE}: count, total, departments [{name, code, level, path, url, children [...]}], market, notes. Paths are the category of get_bunnings_category. ${ONE}`,
    {
      country: country(),
    },
    post("categories"),
  );

  server.tool(
    "get_bunnings_brand",
    `One brand's products on ${SITE} by brand slug (items[].brand_slug) or brand link, with paging and sorts. Returns brand {slug, name, url}, ${LIST}. ${STORE} An unknown brand is a charged 404. ${ONE}`,
    {
      brand: z.string().min(1).max(300).describe("A brand slug (items[].brand_slug, e.g. 'ozito-pxc'), or a Bunnings brand link."),
      ...listing(),
    },
    post("brand"),
  );

  server.tool(
    "get_bunnings_specials",
    `Products Bunnings labels with one promotion (offer, e.g. Redemption Offer, Bulk Pack, New Arrival) inside a category or a search, on ${SITE}. Returns offer, category, query, ${LIST}. ${NO_WAS} ${STORE} ${ONE}`,
    {
      offer: z.string().min(1).max(80)
        .describe("A Bunnings promotion label as the site writes it (facets.offers[].value, e.g. 'Redemption Offer', 'Bulk Pack', 'New Arrival')."),
      category: z.string().max(400).optional()
        .describe("A category path, e.g. '/tools/power-tools' (send category or query; not a department path)."),
      query: z.string().max(150).optional().describe("Or keywords (send category or query)."),
      ...listing(),
      brand: brandFilter(),
    },
    post("specials"),
  );

  server.tool(
    "get_bunnings_store",
    `One Bunnings store of ${SITE} by store code or store link: store_id, name, format (warehouse or small_format), pricing_region, state, address {line1, suburb, state, postcode, country}, formatted_address, phone, latitude, longitude, time_zone, hours [{day, closed, opens, closes}], services, click_and_collect, delivery, drive_and_collect, active, url, market, notes. An unknown store is a charged 404. ${ONE}`,
    {
      store_id: z.union([z.string().max(8), z.number().int()]).optional()
        .describe("A Bunnings store code, e.g. '2435' (send store_id or url)."),
      url: z.string().max(400).optional()
        .describe("Or a Bunnings store link (a bunnings.com.au or bunnings.co.nz /stores/<state>/<store> page)."),
      country: country(),
    },
    post("store"),
  );

  server.tool(
    "find_bunnings_stores",
    `Every store on the Bunnings store locator for one country (${SITE}), filtered by state, suburb, or nearest a postcode (one a store lists) or a latitude / longitude. Returns center, filters_applied, total_stores, matched, count, stores [{store_id, name, format, pricing_region, state, address, phone, latitude, longitude, distance_km, hours, services ...}], market, notes. ${SLOW}`,
    {
      country: country(),
      state: z.string().max(40).optional()
        .describe("Australia: act, nsw, nt, qld, sa, tas, vic or wa. New Zealand: the store's region as stores lists it."),
      suburb: z.string().max(80).optional().describe("Stores whose suburb or name contains this (accents and case ignored)."),
      postcode: z.union([z.string().max(10), z.number().int()]).optional()
        .describe("A 4-digit postcode, e.g. '3194': stores nearest the store that lists it (stores' own postcodes; for any other place send latitude and longitude)."),
      latitude: z.number().optional().describe("With longitude: the stores nearest this point, with distance_km, e.g. -33.8688."),
      longitude: z.number().optional().describe("With latitude, e.g. 151.2093."),
      limit: z.number().int().min(1).max(400).optional()
        .describe("Stores to return, 1-400 (default 20 when nearest a point or postcode, else all)."),
    },
    post("stores"),
  );

  server.tool(
    "get_bunnings_reviews",
    `Customer reviews of one product on ${SITE}, newest to oldest; page 1 holds up to 36, each further page up to 30 (pages 1-8). Returns item_number, name, url, page, total, total_pages, has_more, count, reviews [{id, rating, title, text, submitted_at, verified_purchaser, recommended, pros, cons, helpful_votes, unhelpful_votes, photo_count, syndicated, retailer_responses}], rating, rating_distribution, recommended_count, secondary_ratings, eans (the product's barcodes), model_numbers, market, notes. No reviewer names or locations. An unknown item is a charged 404. ${SLOW}`,
    {
      item_number: itemNumber(),
      url: productUrl(),
      page: z.number().int().min(1).max(8).optional().describe("Page, 1-8 (default 1)."),
      country: country(),
    },
    post("reviews"),
  );

  server.tool(
    "get_bunnings_suggestions",
    `The search terms the Bunnings search box suggests for text typed, on ${SITE}. Returns query, count, suggestions [{text}], market, notes. ${SLOW}`,
    {
      query: z.string().min(2).max(60)
        .describe("The text typed so far (2-60 characters: letters, digits, spaces and & ' . , + - /), e.g. 'pressure wa'."),
      country: country(),
    },
    post("suggestions"),
  );
}
