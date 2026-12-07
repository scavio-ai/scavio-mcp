import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/officedepot.ts: Office Depot (officedepot.com; officemax.com is the same store and
// site), US only, USD. 1 credit per tool. Rules the backend enforces and zod here does not: product and reviews need sku
// or url (if both, they must name the same item); category needs category or url (not both); filters are facet tokens
// (<Facet>--<Value>) and at most 3 in all, the ones in a category path included; the clearance listing is a category
// refinement (Featured_Items--Clearance), not a category. No zod `.default()`: the MCP SDK would post a defaulted field
// on every call.

const SORTS = ["relevance", "newest", "rating", "price_asc", "price_desc"] as const;
const MAX_PAGE = 100;
const MAX_FILTERS = 3;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Office Depot and OfficeMax (officedepot.com, the US office supply retailer; officemax.com is the same online store), US only, prices in USD.";
const PRICES =
  "Prices are Office Depot's online prices as its site shows them to a visitor who is not signed in (business account contract prices are not covered); regular_price and the savings figures are Office Depot's own, as shown; Scavio computes no discount. online_quantity is the quantity shown available online, not a store's stock (store stock and store prices are not offered).";
const ITEM =
  "position, sku, name, brand, url, image, price, price_text, regular_price, regular_price_text, savings_text, unit, rating, review_count, online_quantity, clearance, new, sponsored, more_options, labels, department, category, sub_category, category_id";
const LIST = `retailer, country, currency, page, page_size, total, total_pages, has_more, count, sort, filters_applied [{facet, value, filter}], breadcrumbs [{id, name, url}], items [{${ITEM}}], facets [{name, values [{label, count, filter}]}] (send filter back in filters), category_refinements [{id, name, count, path, url}]`;
const SLOW = "Answers take about 10 to 60 s; allow a client timeout of 180 s.";

const sku = z.union([z.string().min(3).max(12), z.number().int().positive()]).optional()
  .describe("An Office Depot item number: items[].sku of search_officedepot or get_officedepot_category (digits, the number in a product link), e.g. 196517. Send sku or url.");
const itemUrl = z.string().min(10).max(600).optional()
  .describe("Or an officedepot.com product link (items[].url), e.g. https://www.officedepot.com/a/products/196517/.");

const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE} (24 items per page, the site's own size).`),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), newest, rating (customer rating), price_asc or price_desc: Office Depot's sort menu."),
  filters: z.array(z.string().min(4).max(185)).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} refinements exactly as an earlier answer gives them in facets[].values[].filter (brand, color, availability, Featured Items such as On Sale, Clearance or Pickup & Save), e.g. Brand--Pilot, Featured_Items--On_Sale, Featured_Items--Clearance.`),
};

export function registerOfficedepotTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/officedepot/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_officedepot",
    `Office Depot's product search on ${SITE} Keywords, an item number or a manufacturer number, sorted (relevance, newest, rating, price), refined (brand, color, availability, On Sale, Clearance, Pickup & Save, any facet) and paged (24 per page, pages up to ${MAX_PAGE}). Returns query, corrected_query, did_you_mean, redirected_to_category, ${LIST}, notes. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(200)
        .describe("Keywords, an Office Depot item number or a manufacturer number, e.g. stapler. Required."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_officedepot_category",
    `One Office Depot category listing by id, path or link on ${SITE} sorted, refined and paged like search_officedepot (24 per page). Brand pages and deals are refinements of a category, e.g. pens/Brand--Pilot/N-4520 or electronics/Featured_Items--On_Sale/N-9021; clearance is the Featured_Items--Clearance refinement. Returns category {id, name, url}, ${LIST}, categories [{id, name, url, children [{id, name, url}]}] (the category's own tree), notes. ${PRICES} An unknown category is a charged 404. ${SLOW} ${ONE}`,
    {
      category: z.union([z.string().min(1).max(400), z.number().int().positive()]).optional()
        .describe("An Office Depot category: an id (e.g. 530715 or N-530715) or a path as category links write it after /b/ (e.g. paper/N-530715, pens/Brand--Pilot/N-4520). Ids come from categories, category_refinements, breadcrumbs or get_officedepot_suggestions. Send category or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or an officedepot.com category link, e.g. https://www.officedepot.com/b/paper/N-530715."),
      ...listShape,
    },
    post("category"),
  );

  server.tool(
    "get_officedepot_product",
    `One Office Depot item by item number or link on ${SITE} Returns retailer, country, currency, requested_sku, sku, name, brand, manufacturer_number, upc, url, images, breadcrumbs [{name, url, type}], price, price_text, regular_price, regular_price_text, savings {amount, text, expires, details [{type, amount, text, expires, coupon_code}]}, unit, min_quantity, quantity_increment, bulk_prices, subscription {subscribable, percent_off_text, price}, online_quantity, delivery_message, delivery_days, delivery_date, same_day_delivery_eligible, store_pickup_enabled, pickup_only, delivery_only, walk_in_only, clearance, overstock, new, labels, rating, review_count, rating_distribution [{stars, count}], recommended_count, not_recommended_count, question_count, specifications [{name, value}], alternate_skus [{sku, relationships, url}], variants {style_id, attributes [{name, values}], skus [{sku, url, available, attributes}]}, notes. ${PRICES} The delivery message is the promise the page shows to a visitor without a saved address; the flags are Office Depot's own. Review text comes from get_officedepot_reviews. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    { sku, url: itemUrl },
    post("product"),
  );

  server.tool(
    "get_officedepot_reviews",
    `The reviews of one Office Depot item as its page shows them on ${SITE} The 4 newest written reviews, then the reviews with photos the page loads; no further pages. Returns requested_sku, sku, item {name, url}, rating, review_count, rating_range, rating_distribution [{stars, count}], recommended_count, not_recommended_count, question_count, answer_count, sort (newest), total_written, count, reviews and photo_reviews_total, photo_reviews: [{id, rating, rating_range, title, text, date, recommended, syndicated, badges, secondary_ratings [{name, value, range}], helpful_votes, unhelpful_votes, photos, responses [{text, date}]}], notes. total_written counts reviews with text; review_count also counts rating-only reviews. Question counts only, no question or answer text. No reviewer names, ids or locations. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    { sku, url: itemUrl },
    post("reviews"),
  );

  server.tool(
    "get_officedepot_suggestions",
    `What Office Depot's search box suggests for a text on ${SITE} Returns query, count, suggestions [{position, text}] (up to 20, in the site's order), categories [{id, name, url}] (send id to get_officedepot_category), notes. ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(60).describe("The text typed into the search box, e.g. toner. Required."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_officedepot_store",
    `One Office Depot or OfficeMax store by store number on ${SITE} Returns retailer, country, currency, store {store_id, brand, address {line1, line2, city, state, zip}, phone, latitude, longitude, timezone, new_store, hours [{day, text, open, close}], services {usps, shredding, printer_services, tech_recycling, tech_trade_in, ink_refill, photo_print, self_serve_workstations, notary, furniture_showroom, printing_3d, cell_phone_repair, tech_zone, coworking, curbside_pickup}}, notes. The phone is the store's public business number; hours are the site's own text and services its own flags. Not offered: a store's stock or prices, and stores near a ZIP or city. An unknown store is a charged 404. ${ONE}`,
    {
      store_id: z.union([z.string().min(1).max(6), z.number().int().positive()])
        .describe("An Office Depot or OfficeMax store number (digits), e.g. 3248. Required."),
    },
    post("store"),
  );
}
