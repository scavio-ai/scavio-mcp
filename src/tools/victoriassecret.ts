import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/victoriassecret.ts: Victoria's Secret and PINK (victoriassecret.com; brand vs, the
// default, or pink; country us, the default, ca or de, each in its own currency). 1 credit on every tool. Rules the backend
// enforces and zod here does not: product takes id or url (a link's market must agree with country); category takes
// exactly one of id or url (a link's brand must agree with brand); offset needs section_id; stores takes query or
// latitude and longitude, not both; page_token goes with the same query, brand, country, sort and filters. filters are
// {facets[].id: value or [values]}, at most 10 facets and 20 values each. A product or listing the site does not have is a
// charged 404. Usually 2 to 10 s, allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SEARCH_SORTS = ["relevance", "price_desc", "price_asc", "rating", "newest"] as const;
const CATEGORY_SORTS = ["recommended", "top_rated", "best_sellers", "price_desc", "price_asc", "newest", "sale"] as const;

const SITE = "Victoria's Secret (victoriassecret.com), for Victoria's Secret or PINK";
const MARKETS = "country us (default, USD), ca (CAD) or de (EUR).";
const PRICES =
  "Prices are as shown by Victoria's Secret in the market's currency: price is what it asks now and original_price the price it shows next to a sale price (null when it shows only one); price_text and original_price_text are the site's own text. Savings are never computed. badges and callouts are the site's own labels and texts as it shows them.";
const TIME = "Usually 2 to 10 s; allow 60 s.";
const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const TILE =
  "items [{id, generic_id, choice, name, collection, label, url, price, original_price, price_text, original_price_text, multi_buy, clearance, rating, review_count, colors, image, badges}]";

const LISTING_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const brand = z.enum(["vs", "pink"]).optional()
  .describe("vs (Victoria's Secret, the default) or pink (PINK).");
const country = z.enum(["us", "ca", "de"]).optional()
  .describe("us (default, USD), ca (Canada, CAD) or de (Germany, EUR): the store's market.");
const filterValue = z.string().min(1).max(200);
const filters = z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(20)])).optional()
  .describe('The site\'s own filters: an answer\'s facets[].id to one facets[].options[].value or a list of up to 20 (any of them), at most 10 facets, e.g. {"sizes": "34D"} or {"brand": ["Body by Victoria"]}. The facet "brand" is the site\'s own sub-brand list, not the vs / pink brand. Values the site did not apply come back in unmatched_filters.');

export function registerVictoriasSecretTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/victoriassecret/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_victoriassecret",
    `What ${SITE}, finds for the words typed: up to 100 items a page with the site's total, rating and review count, its filters with counts (category, size, style, price, sub-brand, collection, color, rating) and its five sorts, with a next_page_token for the next page. ${MARKETS} In ca and de a price sort follows the site's US prices, so local prices can be a little out of order (the answer's notes say so). Returns store, brand, country, currency, query, sort, filters, unmatched_filters, total, count, next_page_token, has_more, ${TILE}, facets [{id, name, options [{value, name, count, selected}]}], sorts, notes. Send items[].id to get_victoriassecret_product. ${PRICES} ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. push up bra or hoodie."),
      brand,
      country,
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default, the site's own order), price_desc, price_asc, rating or newest."),
      filters,
      page_token: z.string().min(300).max(3000).optional()
        .describe("next_page_token of the previous answer, unchanged, with the same query, brand, country, sort and filters: the next page. null on the last page."),
    },
    post("search"),
  );

  server.tool(
    "get_victoriassecret_product",
    `One product of Victoria's Secret or PINK by its id or link: every style, color and size with the price asked now, the original price during a sale, the site's status and availability per size, the size's online stock figure as the site's product data carries it (online_units), the site's own callouts (e.g. bought in the last day, only a few left), band and cup sizes, description, fabric and images. Rating and reviews are not on the product (rating and review_count come with search and category). Models' names and measurements are never returned. ${MARKETS} Returns store, country, currency, requested, id, brand, collection, name, category, class, url, new, out_of_stock, gift_card, callouts, size_labels, featured, price_range, styles [{generic_id, name, label, description, fabric, colors [{choice, name, color, title, images, badges, ingredients, sizes [{size, size1, size2, variant_id, price, original_price, price_text, original_price_text, price_type, clearance, status, available, online_units, callouts}]}]}], notes. status and available are the site's own (status words such as available, limitedQuantity, backordered); a size the site lists as unavailable has no price. ${PRICES} A product the site does not have is a charged 404. ${TIME} ${CREDITS}`,
    {
      id: z.union([z.string().regex(/^\d{6,12}$/), z.number().int().positive()]).optional()
        .describe("items[].id of search_victoriassecret or get_victoriassecret_category, the number in a product link, e.g. 5000000002. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.victoriassecret.com/us/vs/bras-catalog/5000000002; its market is read from it."),
      country: country.describe("us (default), ca or de. With a url, the link's market is used and country must agree with it."),
    },
    post("product"),
  );

  server.tool(
    "get_victoriassecret_category",
    `One listing of Victoria's Secret or PINK by its id or link, such as push-up bras, new arrivals or sale: its sections with their totals and up to 100 items each, the site's filters and its seven sorts; more of one section with section_id and offset. ${MARKETS} Returns store, brand, country, currency, id, sort, filters, unmatched_filters, total, sections [{id, name, total, offset, count, next_offset, items}], facets [{id, name, options [{value, name, available, selected}]}], sorts, notes; items as in search_victoriassecret plus color, new and callouts. ${PRICES} A listing the site does not have is a charged 404. ${TIME} ${CREDITS}`,
    {
      id: z.string().regex(LISTING_ID).optional()
        .describe("categories[].id of get_victoriassecret_categories (nodes with listing true), e.g. c7a41272-69c9-4233-88f1-b76770be9149. The same ids work in ca and de where the site carries the listing there. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.victoriassecret.com/us/vs/bras/push-up; its market and brand are read from it."),
      brand,
      country,
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("recommended (default), top_rated, best_sellers, price_desc, price_asc, newest or sale."),
      filters,
      section_id: z.string().regex(LISTING_ID).optional()
        .describe("sections[].id of an earlier answer for this listing: more items of that section, with offset."),
      offset: z.number().int().min(0).max(5000).optional()
        .describe("With section_id: the position to start at (next_offset of that section)."),
    },
    post("category"),
  );

  server.tool(
    "get_victoriassecret_categories",
    `The main menu of Victoria's Secret or PINK on the US store: its sections and every listing link with the id to send to get_victoriassecret_category (the same ids work with country ca and de, where the site carries that listing). Returns store, brand, country, count, categories [{name, url, id, listing, children [{name, url, id, listing, group}]}], notes. A node with listing true has an id; other links are pages without a product grid and come with their url only. ${TIME} ${CREDITS}`,
    { brand },
    post("categories"),
  );

  server.tool(
    "get_victoriassecret_stores",
    `The Victoria's Secret and PINK stores near a US ZIP code, a place or a point, nearest first (up to 15), as the site's own store locator lists them: name, banner, address, published store phone, distance in miles, map point, regular weekly hours (24-hour clock, local time; holiday hours not included), what the store carries and its services. Returns store, country, query, latitude, longitude, origin, count, stores [{id, name, banner, address, phone, distance_miles, latitude, longitude, hours, includes, services, available, url}], notes. Store stock is not offered. ${TIME} ${CREDITS}`,
    {
      query: z.string().min(2).max(100).optional()
        .describe('A US ZIP code or a place such as "Chicago, IL". Send query or latitude and longitude.'),
      latitude: z.number().min(-90).max(90).optional().describe("Or the point to search from, with longitude."),
      longitude: z.number().min(-180).max(180).optional().describe("Or the point to search from, with latitude."),
    },
    post("stores"),
  );
}
