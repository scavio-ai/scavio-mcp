import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/wallapop.ts: Wallapop, the second-hand marketplace of Spain, Italy and Portugal
// (country es / it / pt, EUR, text in each site's language). 1 credit on every tool. Rules the backend enforces and zod
// here does not: search needs query or category_id; subcategory_id needs category_id; city or latitude + longitude, not
// both, and latitude and longitude together; distance_km needs a place; min_price not above max_price; next_page goes
// with country only; item takes one of slug, id or url (a link's site must match country); seller_items pages with
// next_page, seller_reviews with page. An unknown city is a refused input (400). A removed listing or an unknown user id
// is a charged 404. Usually 1 to 8 s, allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Wallapop, the second-hand marketplace of Spain, Italy and Portugal";
const MARKET =
  "country es (default), it or pt: prices in EUR, titles, categories and labels in the language of that Wallapop site as Wallapop gives them.";
const PRICES = "price is the asking price as shown by Wallapop. Savings are never computed.";
const PRIVACY =
  "Privacy: a seller comes back as a Wallapop user id with the site's own top-profile and professional flags only; a professional seller keeps the shop name Wallapop shows. A seller's name, picture, profile link, join date and location are never returned, nor the map point of a listing or seller. Phone numbers and email addresses written into titles, descriptions and reviews are replaced with [phone removed] / [email removed].";
const TIME = "Usually 1 to 8 s; allow 60 s.";
const ROW =
  "id, slug, url, title, description, price, currency, category_id, categories [{id, name}], images, reserved, shipping {shippable, seller_ships}, location {city, region, province, postal_code, country_code}, promoted, is_refurbished, has_warranty, created_at, modified_at, seller {user_id, is_top_profile}";

const country = z.enum(["es", "it", "pt"]).optional()
  .describe("es (Spain, default), it (Italy) or pt (Portugal): the Wallapop site to read.");
const userId = z.string().min(10).max(14)
  .describe("items[].seller.user_id of search_wallapop or seller.user_id of get_wallapop_item, e.g. wzyn587ge2j5.");

export function registerWallapopTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/wallapop/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_wallapop",
    `Listings on ${SITE}, for the words typed and the category chosen, around a main city or a point: 40 listings a page in Wallapop's own order or by newest, closest, price low or price high, with its distance, price, condition, shippable-only and date filters, and a next_page value for the following 40. Without a place the search centres on the market's main city (Madrid, Roma, Lisboa), as the site does. Without distance_km Wallapop mixes in listings from its other markets (location.country_code tells; the answer's notes say so); distance_km keeps a search local. No total count is given. ${MARKET} Returns site, country, language, currency, query, category_id, subcategory_id, city, latitude, longitude, distance_km, min_price, max_price, condition, shippable_only, posted_within, sort, page_size, count, has_more, next_page, items [{${ROW}}], notes. ${PRICES} ${PRIVACY} ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Wallapop's search box, e.g. bicicleta or iphone 13. Send query, category_id or both."),
      country,
      category_id: z.union([z.string().regex(/^\d{1,6}$/), z.number().int().positive().max(999999)]).optional()
        .describe("categories[].category_id of get_wallapop_categories, e.g. 17000 (bikes) or 100 (cars)."),
      subcategory_id: z.union([z.string().regex(/^\d{1,6}$/), z.number().int().positive().max(999999)]).optional()
        .describe("subcategory_id of a deeper node of get_wallapop_categories, e.g. 10108. Needs its category_id."),
      city: z.string().min(2).max(60).optional()
        .describe("A main city of the market (province or district capitals and the largest cities, e.g. Madrid, Barcelona, Sevilla, Milano, Lisboa, Porto). Any other place: send latitude and longitude instead."),
      latitude: z.number().min(-90).max(90).optional().describe("Centre of the search, with longitude (instead of city)."),
      longitude: z.number().min(-180).max(180).optional().describe("Centre of the search, with latitude (instead of city)."),
      distance_km: z.number().int().min(1).max(500).optional()
        .describe("Only listings within this many km (1-500) of the city or point. Needs city or latitude and longitude."),
      min_price: z.number().min(0).max(100000000).optional().describe("Lowest price in EUR."),
      max_price: z.number().min(0).max(100000000).optional().describe("Highest price in EUR."),
      condition: z.array(z.enum(["new", "as_good_as_new", "good", "fair", "has_given_it_all"])).min(1).max(5).optional()
        .describe("Only these conditions: new, as_good_as_new, good, fair, has_given_it_all."),
      shippable_only: z.boolean().optional().describe("true: only listings that can be shipped."),
      posted_within: z.enum(["today", "last_7_days", "last_30_days"]).optional()
        .describe("today, last_7_days or last_30_days: Wallapop's own date filter, which goes by a listing's last update (modified_at)."),
      sort: z.enum(["relevance", "newest", "closest", "price_asc", "price_desc"]).optional()
        .describe("relevance (default, Wallapop's own order), newest, closest, price_asc or price_desc."),
      next_page: z.string().min(20).max(5000).optional()
        .describe("next_page of the previous answer, unchanged: the next 40 listings. It carries the whole search, so send it with country only. Valid for about a day."),
    },
    post("search"),
  );

  server.tool(
    "get_wallapop_item",
    `One listing on ${SITE} by its slug, id or link: title, description, price as shown (and the instalment price where Wallapop shows one, e.g. on cars), condition, brand, model, every attribute Wallapop lists (size, colour, storage; year, km, engine and gearbox on cars), categories, photos, the reserved, sold and expired flags, views and favourites as shown, Wallapop's delivery options with their cost and delivery days, whether it can be bought on Wallapop, the city and postal code, and the seller. ${MARKET} Returns site, country, language, currency, requested, id, slug, url, title, description, type, price, financed_price, retail_price, condition {code, name}, brand, model, color, size, characteristics, attributes [{key, name, value, code}], category_id, categories, images, reserved, sold, expired, on_hold, promoted, is_refurbished, views, favorites, location {city, postal_code, country_code}, modified_at, shipping {shippable, seller_ships, options [{carrier, method, cost, currency, discounted_cost}], delivery_days {from, to}, buy_online, offers_accepted, installment_methods}, availability, item_condition, seller {user_id, is_professional, is_top_profile, business_name}, notes. ${PRICES} ${PRIVACY} A listing that was removed is a charged 404. ${TIME} ${CREDITS}`,
    {
      slug: z.string().min(8).max(300).optional()
        .describe("items[].slug of search_wallapop or get_wallapop_seller_items, e.g. iphone-13-87-128gb-1333360034. Send one of slug, id or url."),
      id: z.string().min(10).max(14).optional()
        .describe("Or items[].id of search_wallapop, e.g. 8j3832nkeyz9. Without country the item's own market is used."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an item link on es, it or pt.wallapop.com (items[].url of search_wallapop); its site sets the market."),
      country: country.describe("es, it or pt; default es for a slug, the link's site for a url, the item's own market for an id. Must match a link's site."),
    },
    post("item"),
  );

  server.tool(
    "get_wallapop_categories",
    `Wallapop's own category tree for a market, in the language of its site: every category and subcategory with the category_id and subcategory_id to send to search_wallapop. ${MARKET} Returns site, country, language, currency, count, categories [{id, name, category_id, subcategory_id, children}], notes. ${TIME} ${CREDITS}`,
    { country },
    post("categories"),
  );

  server.tool(
    "get_wallapop_seller_items",
    `The listings a seller has on ${SITE}, by the seller's user id: 40 a page in Wallapop's own order with a next_page value for the following page, each with price, condition, attributes, photos and shipping. ${MARKET} Returns site, country, language, currency, user_id, page_size, count, has_more, next_page, items [{id, slug, url, title, description, price, currency, category_id, condition {code, name}, attributes, images, shipping {shippable, seller_ships}, promoted, is_refurbished, has_warranty}], notes. ${PRICES} The seller is given by user id only. Phone numbers and email addresses written into listings are replaced with [phone removed] / [email removed]. An unknown user id is a charged 404. ${TIME} ${CREDITS}`,
    {
      user_id: userId,
      country,
      next_page: z.string().min(8).max(700).optional()
        .describe("next_page of the previous get_wallapop_seller_items answer for the same user_id, unchanged. null on the last page."),
    },
    post("seller_items"),
  );

  server.tool(
    "get_wallapop_seller_reviews",
    `The reviews a seller has on ${SITE}, by the seller's user id, 40 a page, newest first: rating from 1 to 5, Wallapop's 0 to 100 score, the comment where one was written, the date, the kind of deal (buy or sell), whether it was shipped, and the item reviewed where Wallapop names it. ${MARKET} Returns site, country, language, currency, user_id, page, page_size, count, has_more, reviews [{id, rating, score, comment, date, published, type, shipped, item {id, title, slug, url, category_id}}], notes. Reviewers are never returned (no name, picture, profile link or id). Phone numbers and email addresses written into comments are replaced with [phone removed] / [email removed]. An unknown user id is a charged 404. ${TIME} ${CREDITS}`,
    {
      user_id: userId,
      country,
      page: z.number().int().min(1).max(100).optional().describe("Page, 1-100, 40 reviews a page (default 1)."),
    },
    post("seller_reviews"),
  );
}
