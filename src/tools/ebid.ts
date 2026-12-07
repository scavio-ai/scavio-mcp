import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ebid.ts: eBid (ebid.net, the online auction and fixed-price marketplace; 23 country
// sites and the eu hub, one shared listing pool). 1 credit on every tool. Rules the backend enforces and zod here does
// not: search and completed need query or category; listing needs id or url (not both); postcode and distance go
// together; min_price must not be above max_price; stores needs a query with by, sort or page. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call. Values are as shown by eBid; ended listings are never sold prices.

const COUNTRIES = ["uk", "us", "au", "ca", "ie", "nz", "in", "hk", "my", "sg", "za", "eu", "de", "at", "fr", "es", "it", "nl", "be", "dk", "se", "no", "pt", "br"] as const;
const LOCATED_IN = COUNTRIES.filter((c) => c !== "eu") as unknown as [string, ...string[]];
const SORTS = ["ending_soonest", "ending_latest", "title_asc", "title_desc", "price_asc", "price_desc", "newest", "used_first", "new_first"] as const;
const COMPLETED_SORTS = ["closed_newest", "closed_oldest", "title_asc", "title_desc", "price_asc", "price_desc", "newest_start", "used_first", "new_first"] as const;
const DISTANCES = [5, 10, 25, 100, 200, 500, 1000] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.";
const SITE = "eBid (ebid.net, the online auction and fixed-price marketplace; 23 country sites and the eu hub, chosen with country, uk by default). Scavio fetches the public eBid page on request; values are returned as shown by eBid.";
const MARKET = "Every answer carries country and site {code, name, currency, language}.";
const SELLER = "seller {username, feedback_score, address_verified, new_member, registered_business, has_store} (eBid's own badges)";
const ROW = `position, listing_id (the input of get_ebid_listing), title, url, image, buy_now_price, bid_price (the current bid, or the starting bid before any bid) {amount, currency, text, converted (eBid's estimate converted from the seller's currency)}, make_offer, shipping {amount, currency, converted, text (e.g. Free), calculate (eBid asks for a destination)}, ${SELLER}, quantity, views, time_left, time_left_seconds, run_until_sold, listed_ago (newest sort), distance (postcode search)`;
const PAGING = "total (the site's own count), page, page_size (59), pages, from, to, count, has_more";
const FILTERS = "Filters: category, condition, min_price / max_price (site currency), buy_now_only, located_in, postcode + distance, min_feedback, search_descriptions";

const country = () =>
  z.enum(COUNTRIES).optional()
    .describe(`The eBid country site: ${COUNTRIES.join(", ")} (uk is the default; eu is eBid's Europe hub). The site sets the language, the currency prices are estimated in and the listings offered to that market.`);
const page = (description = "Page (1-500), 59 listings per page.") =>
  z.number().int().min(1).max(500).optional().describe(description);
const username = () =>
  z.string().min(1).max(60).describe("An eBid username (items[].seller.username), or an ebid.net member link. Example: gusfirefly.");

const filterFields = () => ({
  category: z.union([z.string().min(1).max(7), z.number().int().positive()]).optional()
    .describe("An eBid category id (categories[].category_id or get_ebid_categories category_id, e.g. 642 Coins & Banknotes)."),
  condition: z.enum(["new", "used", "refurbished", "unused", "parts"]).optional()
    .describe("new, used, refurbished, unused or parts (eBid's condition filter)."),
  min_price: z.number().min(0).max(10_000_000).optional().describe("Lowest price, in the site's currency."),
  max_price: z.number().min(0).max(10_000_000).optional().describe("Highest price, in the site's currency."),
  buy_now_only: z.boolean().optional().describe("true: only listings with a buy-now price."),
  located_in: z.enum(LOCATED_IN).optional().describe("Only items located in this country (a country site code, e.g. us)."),
  postcode: z.string().min(2).max(12).optional()
    .describe("With distance: only items within that distance of this postcode / ZIP. Example: SW1A 1AA."),
  distance: z.number().int().optional()
    .describe(`With postcode: ${DISTANCES.join(", ")} (miles on the English sites, as eBid offers them).`),
  min_feedback: z.number().int().min(0).max(1_000_000).optional().describe("Only sellers with at least this feedback score."),
  search_descriptions: z.boolean().optional().describe("true: match the query in listing descriptions too."),
});

export function registerEbidTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ebid/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_ebid",
    `Search live listings on ${SITE} ${FILTERS}; sort: ending_soonest (default), ending_latest, title_asc, title_desc, price_asc, price_desc, newest, used_first, new_first. Returns query, sort, filters, ${PAGING}, items [{${ROW}}], categories [{name, count, category_id, children}] (the category counts for this search), notes. ${MARKET} Not available: shipping calculator, search suggestions. ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords, as typed in the eBid search box (required unless category is given). Example: lego."),
      country: country(),
      sort: z.enum(SORTS).optional()
        .describe("ending_soonest (default), ending_latest, title_asc, title_desc, price_asc, price_desc, newest, used_first or new_first."),
      page: page(),
      ...filterFields(),
    },
    post("search"),
  );

  server.tool(
    "get_ebid_completed",
    `Ended listings on ${SITE} Same filters as search_ebid; sort: closed_newest (default), closed_oldest, title_asc, title_desc, price_asc, price_desc, newest_start, used_first, new_first. Ended is not sold: eBid's ended list includes listings that closed unsold, and a listing that ended with 0 bids did not sell (open it with get_ebid_listing for bids and the sale outcome). Returns query, sort, filters, ${PAGING}, items [{position, listing_id, title, url, image, price (the seller's currency), price_estimate (eBid's estimate in the site currency), seller, quantity, views, closed_at, closed_at_text, run_until_sold}], notes. ${MARKET} ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords (required unless category is given). Example: lego."),
      country: country(),
      sort: z.enum(COMPLETED_SORTS).optional()
        .describe("closed_newest (default), closed_oldest, title_asc, title_desc, price_asc, price_desc, newest_start, used_first or new_first."),
      page: page(),
      ...filterFields(),
    },
    post("completed"),
  );

  server.tool(
    "get_ebid_listing",
    `One eBid listing by id or link, live, ended or sold: listing_id, title, url, status (live, ended or sold), availability, ended_at, price {amount, currency} (the listing's own currency), buy_now_price, bid_price, starting_bid (each with eBid's estimate in the site currency), fixed_price, reserve_text (e.g. No Reserve), bids, auto_extend, listing_type, condition, condition_text, dispatch_time, brand, barcode, quantity, views, item_location, start_at, close_at, run_until_sold, time_left_seconds, shipping {to, cost, total_buy_now, total_bid, services [{service, price}]}, payment_methods, returns, seller_notice, category [{name, path}], store {name, slug}, seller {username, feedback_score, badges, member_for, recent_activity, country, country_code}, bid_history [{time, amount, reserve_met, proxy_bid}] (no bidder names), sale {method, method_text, date, amount} (how it sold, as shown; never the buyer), questions [{question, answer}] (never the asker), description, images, notes. An unknown id is a charged 404. ${MARKET} ${ONE}`,
    {
      id: z.union([z.string().min(5).max(12), z.number().int().positive()]).optional()
        .describe("An eBid listing id (items[].listing_id). Example: 230666573."),
      url: z.string().min(1).max(500).optional()
        .describe("An ebid.net listing link, instead of id (any country site)."),
      country: country(),
    },
    post("listing"),
  );

  server.tool(
    "get_ebid_categories",
    `eBid's category tree with live listing counts: without path, the top-level categories and their subcategories; with path, that category (name, category_id, total_listings, ancestors) with its subcategories and the eBid stores featured there [{name, slug, owner}]. An unknown path is a charged 404. ${MARKET} ${ONE}`,
    {
      path: z.string().min(1).max(300).optional()
        .describe("A category path as the site's links give it (subcategories[].path, e.g. coins-banknotes/banknotes; paths follow the site's language). Without it: the top-level tree."),
      country: country(),
    },
    post("categories"),
  );

  server.tool(
    "get_ebid_seller",
    `One eBid member's public profile: username, feedback_score, positive_percent, total_comments, positive, neutral, negative, account_status (eBid's tier, e.g. PLATINUM), member_since, listings_running, seller_country, seller_country_code, address_verified, new_member, registered_business, stores [{name, slug, listing_count}], listing_categories, notes. last_active is null: eBid shows it on the member's listings and stores, not on the profile. Never the town or the profile text. An unknown username is a charged 404. ${MARKET} ${ONE}`,
    {
      username: username(),
      country: country(),
    },
    post("seller"),
  );

  server.tool(
    "get_ebid_seller_feedback",
    `One eBid member's feedback, newest first, 50 per page: username, summary {feedback_score, positive_percent, total_comments, positive, neutral, negative}, page, page_size, count, has_more, items [{id, rating (positive, neutral or negative), rating_label, role (the member's role in the trade, as eBid labels it), listing {listing_id, title, url}, date, date_text, comment, reply}], notes. The other party's username is never returned. An unknown username is a charged 404. ${MARKET} ${ONE}`,
    {
      username: username(),
      country: country(),
      page: page("Page (1-500)."),
    },
    post("seller-feedback"),
  );

  server.tool(
    "get_ebid_seller_listings",
    `One eBid member's live listings offered to the site's market, with search_ebid's sorts: username, sort, ${PAGING}, items [{${ROW}}], categories, notes. No live listing (or an unknown username) is a charged 404. ${MARKET} ${ONE}`,
    {
      username: username(),
      country: country(),
      page: page(),
      sort: z.enum(SORTS).optional().describe("Same sorts as search_ebid."),
    },
    post("seller-listings"),
  );

  server.tool(
    "get_ebid_store",
    `One eBid store by slug or link: name, slug, url, owner {username, feedback_score, badges}, recent_activity, description, store_categories [{name, count, path, children}], more_stores_by_owner, ${PAGING}, items [{${ROW}}], notes. An unknown store is a charged 404. ${MARKET} ${ONE}`,
    {
      store: z.string().min(1).max(200)
        .describe("An eBid store slug as in its link (stores[].slug, e.g. CoinOtter, Stevos-Coins), or an ebid.net store link."),
      country: country(),
      page: page(),
    },
    post("store"),
  );

  server.tool(
    "get_ebid_stores",
    `Find eBid stores: by title (default), stores whose name matches the query, 20 per page with sort (title_asc, title_desc, listings_asc, listings_desc): total, page, count, has_more, stores [{name, slug (the input of get_ebid_store), url, banner, owner {username, feedback_score, badges}, listing_count, description}]; by owner, the stores of one username; without a query, the store directory (total_stores, categories [{name, store_count, path, children}]). A query is required with by, sort or page. ${MARKET} ${ONE}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Store name words (by title), or a username (by owner). Without it: the store directory. Example: coins."),
      by: z.enum(["title", "owner"]).optional()
        .describe("title (default): stores whose name matches; owner: the stores of one username."),
      sort: z.enum(["title_asc", "title_desc", "listings_asc", "listings_desc"]).optional()
        .describe("title_asc, title_desc, listings_asc or listings_desc (by title only)."),
      country: country(),
      page: page("Page (1-500), 20 stores per page (by title only)."),
    },
    post("stores"),
  );

  server.tool(
    "get_ebid_home",
    `The listings on an eBid site's home page: featured, closing_soon, new_listings [{position, listing_id, title, url, image, price, seller}], recently_sold (the uk and us sites only; null elsewhere; the seller, never the buyer) and featured_stores [{name, slug, owner, description}], notes. ${MARKET} ${ONE}`,
    {
      country: country(),
    },
    post("home"),
  );
}
