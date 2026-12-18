import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/trademe.ts: Trade Me (trademe.co.nz), New Zealand's online marketplace. One market,
// New Zealand in NZD, Marketplace listings only (Motors, Property and Jobs are not included); no country or language
// param. Two tools, 1 credit each. Rules the backend enforces and zod here does not: search needs query, category or
// both; query needs a letter or digit; min_price / max_price need a category (Trade Me offers its price filter on a
// category search only) and min_price is not above max_price; nine category trees Trade Me shows on a different search
// page are refused (400); listing takes exactly one of id or url (a listing link on trademe.co.nz). A listing Trade Me
// does not have is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SITE = "Trade Me (trademe.co.nz), New Zealand's online marketplace";
const MARKET =
  "New Zealand only: prices in NZD, Marketplace listings only (Motors, Property and Jobs are not included).";
const PRICES =
  "Prices are as shown on Trade Me, in NZD; savings are never computed. price_display is the price text the page shows (current bid, Buy Now price, asking price or price per item); was_price and percentage_off are set only where Trade Me shows them, else null.";
const KIND =
  "listing_type is auction (bids, maybe with a Buy Now price), buy_now (Buy Now only) or classified (an asking price, no bidding). reserve is the reserve state the page shows: met, not_met (Trade Me shows Reserve not met while the bids are below the reserve, and on an auction without bids) or not_applicable (Buy Now and classified listings).";
const PRIVACY =
  "Privacy: no bidder is ever returned (bid counts and amounts only, as shown) and private sellers' names are never returned. A private seller is a Trade Me member id, seller type private, region and feedback figures only; an in-trade seller adds its business name and its Trade Me Store link where it has one. Phone numbers, email addresses and bank account numbers written into listings are replaced with [phone removed] / [email removed] / [bank account removed].";
const TIME = "Usually 6 to 10 s, up to 20 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Trade Me.";
const ROW =
  "id, url, title, subtitle, listing_type, category {id, path}, image, images, price_display, buy_now_price, start_price, asking_price, highest_bid, bid_count, reserve, was_price, percentage_off, clearance, has_buy_now, is_new, start_time, closing_time, shipping {price, destination, delivery_days_min, delivery_days_max, rural}, free_shipping, pickup, afterpay, sponsored, seller {member_id, region}";

const SORTS = [
  "relevance", "featured", "price_asc", "price_desc", "buy_now_asc", "buy_now_desc", "most_bids", "newest",
  "closing_soon", "title", "largest_discount",
] as const;
const REGIONS = [
  "new_zealand", "north_island", "northland", "auckland", "waikato", "bay_of_plenty", "gisborne", "hawkes_bay",
  "taranaki", "whanganui", "manawatu", "wairarapa", "wellington", "south_island", "nelson_bays", "marlborough",
  "west_coast", "canterbury", "timaru_oamaru", "otago", "southland", "international",
] as const;

const price = () => z.number().int().min(0).max(100000000);

export function registerTrademeTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/trademe/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_trademe",
    `Marketplace listings on ${SITE}, for the words typed, the category chosen or both, with Trade Me's filters (new or used, Buy Now only, free shipping or pick-up, clearance or on sale, the seller's region, a price range in NZD within a category) and its 11 sort orders (best match, featured first, lowest or highest price, lowest or highest Buy Now, most bids, latest listings, closing soon, title, largest discount): 56 results a page, pages 1 to 500, with the result count the page shows, the sub-categories with their counts, the did-you-mean suggestion and the filter counts (regions, conditions, shipping). ${MARKET} Returns site, country, currency, query, category, sort, sort_label, condition, buy_now, shipping, clearance, region, min_price, max_price, page, total, has_more, url, count, sponsored_count, left_out, did_you_mean, breadcrumbs [{id, name, path}], categories [{id, name, path, count}], facets {regions, conditions, shipping} (each [{value, name, count}]), items [{${ROW}}], notes. items come in the order Trade Me shows them; sponsored rows (sponsored true) are the promoted listings the page adds on top of the 56. highest_bid and bid_count are set on auctions (bid_count 0 while nobody has bid); buy_now_price is the Buy Now price where the listing has one; start_price is an auction's starting price and asking_price a classified's asking price. shipping is the shipping price the page suggests, with its delivery days; pickup is the listing's pick-up setting (allowed, required, not_offered). A search without a category covers all of Trade Me: rows from Motors, Property and Jobs are left out (left_out counts them on the page) and total includes them; send a category for a Marketplace-only count. A category without words is that category's own page, with its sub-categories and their listing counts. Result rows carry the seller's member id and region only: send items[].id to get_trademe_listing for the seller type, an in-trade seller's business name and the feedback figures. Send categories[].path or breadcrumbs[].path back as category. ${PRICES} ${KIND} ${PRIVACY} Nine category trees Trade Me shows on a different search page are a refused 400 that says what to send instead: art, baby-gear, books, crafts, health-beauty, movies-tv/bulk-lots and travel-events-activities without words, movies-tv/vhs and pottery-glass with or without words. A page past the last one answers an empty list with a note. Not offered: Motors, Property, Jobs, a category tree, questions and answers, seller or store pages, payment-type and district filters. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Trade Me's search box, e.g. kettle or star wars. Send query, category or both."),
      category: z.string().min(1).max(300).optional()
        .describe("A Marketplace category path as categories[].path, breadcrumbs[].path or a listing's category.path give it, e.g. toys-models/lego-building-toys or home-living/kitchen; or a category link on trademe.co.nz, a /a/marketplace/<category path> address. Without query: the category's own page, with its sub-categories and their counts."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, Trade Me's Best match), featured, price_asc, price_desc, buy_now_asc, buy_now_desc, most_bids, newest (Latest listings), closing_soon, title or largest_discount."),
      condition: z.enum(["new", "used"]).optional()
        .describe("new or used. Default: both."),
      buy_now: z.boolean().optional()
        .describe("true: only listings with a Buy Now price (Trade Me's Buy Now filter)."),
      shipping: z.enum(["free", "pickup"]).optional()
        .describe("free (free shipping) or pickup (pick-up available). Default: all listings."),
      clearance: z.enum(["clearance", "on_sale"]).optional()
        .describe("clearance or on_sale: Trade Me's Clearance filter. Default: all listings."),
      region: z.enum(REGIONS).optional()
        .describe(`The seller's region (Trade Me's region filter), one of ${REGIONS.join(", ")}. Default: all regions.`),
      min_price: price().optional()
        .describe("Lowest price in whole NZD. Needs a category: Trade Me offers its price filter on a category search only."),
      max_price: price().optional()
        .describe("Highest price in whole NZD. Needs a category."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-500, 56 results a page (default 1)."),
    },
    post("search"),
  );

  server.tool(
    "get_trademe_listing",
    `One Marketplace listing on ${SITE} by its id or link: title, the description as the seller wrote it, attributes, brand and GTIN where given, price as shown, Buy Now and start price, reserve state, bid count, highest bid and next bid, closing time, quantity, page views and watchers, shipping options with prices, payment options, photos, the category with its breadcrumbs and the seller. ${MARKET} Returns site, country, currency, requested, id, url, title, subtitle, listing_type, status, relisted_as, category {id, name, path, breadcrumbs [{id, name, path}]}, is_new, attributes [{name, value}], product {brand, gtin, manufacturer_code}, sku, price_display, buy_now_price, start_price, asking_price, highest_bid, bid_count, reserve, was_price, percentage_off, clearance, has_buy_now, next_bid_minimum, accepts_offers, start_time, closing_time, quantity_remaining, available, views, watchers, shipping, shipping_options [{method, price, pickup}], pickup, payment_options, payment_methods, afterpay, buyer_protection, images, body, region, seller {member_id, type, name, store_url, region, feedback_count, positive_feedback_percent}, notes. highest_bid, bid_count, start_price and next_bid_minimum are set on auctions, asking_price on classifieds. quantity_remaining is the listing's remaining quantity; available is the figure the page shows (Trade Me shows 10+ above 10). views is the page view count and watchers the number of members who saved the listing to their watchlist, as the page shows them. shipping_options lists each option as shown (method, price in NZD, pickup true for a pick-up option). status is closed once the closing time has passed; relisted_as is the id Trade Me relisted a closed listing as, where it shows one. seller.type is private or business; seller.name and seller.store_url are set for in-trade sellers only, and positive_feedback_percent as the page prints it. ${PRICES} ${KIND} ${PRIVACY} Questions and answers are not returned. A listing Trade Me does not have, or one outside the Marketplace, is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.union([z.string().regex(/^[1-9]\d{6,11}$/), z.number().int().min(1000000).max(999999999999)]).optional()
        .describe("items[].id of search_trademe: the listing number in a Trade Me link, e.g. 6278616424. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a Marketplace listing link on trademe.co.nz (items[].url of search_trademe): a /a/marketplace/<category path>/listing/<id> address, or the short /a/listing/<id> form."),
    },
    post("listing"),
  );
}
