import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/whatnot.ts: Whatnot (whatnot.com, the live-shopping marketplace: live auction shows
// and buy it now listings). 1 credit per tool; search_whatnot and get_whatnot_listing in a market other than us cost 2.
// Rules the backend enforces and zod here does not: listing and show need one of id or url (not both); the seller
// tools need one of username or url (refused inputs are a 400, not charged). No zod `.default()`: the MCP SDK would
// post a defaulted field on every call. Every list is the first page only (Whatnot has no page parameter). Values are
// as shown by Whatnot.

const MARKETS = ["us", "gb", "ca", "de", "au", "fr", "nl", "at"] as const;
const SORTS = ["relevance", "price_asc", "price_desc", "newest"] as const;
const FORMATS = ["buy_it_now", "auction"] as const;
const SHOW_STATUSES = ["live", "upcoming"] as const;
const SHOW_SORTS = ["recommended", "viewers_desc", "viewers_asc"] as const;

const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const MARKET_CREDITS = `1 credit as a US visitor, 2 credits in another market (gb, ca, de, au, fr, nl, at). ${BILL}`;
const SLOW = "Allow a client timeout of at least 180 s.";
const SITE = "Whatnot (whatnot.com, the live-shopping marketplace; data as shown by Whatnot).";
const FIRST = "First page only (Whatnot loads more by scrolling, with no page parameter): narrow with filters, sorts or price bands to reach other listings; totals are Whatnot's own counts.";
const MONEY = "price {amount, currency} (in the listing's own currency, the seller's, as shown by Whatnot), price_type (starting_price for an auction: the price bidding starts at; buy_it_now_price for buy it now)";
const NO_BIDS = "Current bid, bid count, timer and winner are shown only to signed-in viewers inside a live show, so they are not returned; sold prices and price history are not shown to visitors either.";
const SELLER = "seller {username (the public shop handle), url, rating, review_count, and where the page carries them followers, following, sold_count, average_ship_days, verified, premier_shop, badges [{label, title}], ship_from_country, is_live, on_vacation}. Display name and bio only for accounts Whatnot itself marks as business sellers (business_seller true); never avatars, store images, or bidder, buyer, reviewer, viewer or chat names";
const ITEM = `id (the input of get_whatnot_listing), url, title, subtitle (e.g. size and condition), format (buy_it_now, auction, giveaway), ${MONEY}, status, quantity, image_url, show_id (the show an item is sold in, when it is), is_live, flash_sale {original_price, sale_price, ends_at} (when the seller runs one)`;
const SHOW_ROW = "id (the input of get_whatnot_show), url, title, status (live, upcoming), start_time, viewers, watchlist_count, categories [{label, name}], tags, thumbnail_url, seller {username, url, premier_shop, badges}";

const market = () =>
  z.enum(MARKETS).optional()
    .describe("Visitor market (default us): us, gb, ca, de, au, fr, nl or at. Whatnot sets the market from where the visitor is: us is read as a US visitor (1 credit), the others as a visitor in that country (2 credits). Prices stay in each listing's own currency as Whatnot shows them (USD, GBP, CAD, EUR, AUD).");
const strList = (description: string) =>
  z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional().describe(description);
const userRef = {
  username: z.string().min(1).max(60).optional().describe("Seller username (seller.username), e.g. clovrcards. Send username or url."),
  url: z.string().min(10).max(400).optional().describe("A whatnot.com/user/<username> link, instead of username."),
};

export function registerWhatnotTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/whatnot/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_whatnot",
    `Search the listings (buy it now and auction items) of ${SITE} By keyword, with sorts relevance (Whatnot's Best Match, default), price_asc, price_desc, newest and filters buying_format, price_min / price_max, condition, category, ship_from, premier_shop. Returns market, market_currency, query, sort, filters, page_size (24), count, total (all matches; for very broad queries Whatnot's counts stop at 600,000 and total_note says so), has_more, items [{${ITEM}, seller}], facets {categories [{value, label, count, children}], formats, seller_ratings, premier_shop, ship_from, price_range, attributes (Condition, Size, Brand, Grade ... as Whatnot lists them for the query)}. Price sorts and filters compare each listing's own amount in its own currency (Whatnot does not convert). In another market only relevance puts that market's local sellers first; with an explicit sort rows come from all sellers, many in USD. ${FIRST} ${NO_BIDS} ${MARKET_CREDITS} ${SLOW}`,
    {
      query: z.string().min(1).max(200).describe("Search keywords, as typed in the Whatnot search box. Example: charizard."),
      country: market(),
      sort: z.enum(SORTS).optional().describe("relevance (Whatnot's Best Match, default), price_asc, price_desc or newest (Newly Listed)."),
      buying_format: z.enum(FORMATS).optional().describe("buy_it_now, or auction (items sold by live auction in a show)."),
      price_min: z.number().min(0).max(10_000_000).optional()
        .describe("Lowest price, whole units (decimals allowed), compared with each listing's own amount in its own currency (no conversion): 20 matches 20 USD, 20 GBP and 20 EUR alike."),
      price_max: z.number().min(0).max(10_000_000).optional().describe("Highest price, compared the same way as price_min."),
      condition: strList("Conditions as Whatnot writes them (facets.attributes.Condition, e.g. New, Used, Graded, Near Mint), up to 10."),
      category: strList("Category values from facets.categories[].value (e.g. pokemon_cards, sneakers), up to 10."),
      ship_from: strList("Two-letter countries the seller ships from (facets.ship_from[].value, e.g. US), up to 10."),
      premier_shop: z.boolean().optional().describe("true: only Premier Shop sellers (Whatnot's own seller programme)."),
    },
    post("search"),
  );

  server.tool(
    "get_whatnot_listing",
    `One Whatnot listing by id or link: id, listing_number, url, title, subtitle, description (the seller's text), status, format, ${MONEY}, localized_price (Whatnot's own conversion for the visitor's market, labelled, when the listing is in another currency), discounted_price, market, quantity, created_at, condition, attributes [{label, value}] (size, grading service, grade, ...), images, video_count, accepts_offers, auction {starting_price, scheduled_shows [{id, title, status, start_time, viewers, watchlist_count, categories}], note} for auction items, shows (for buy it now items sold in a show), product {id, variant_count}, allows_right_of_withdrawal, ${SELLER}, more_from_seller (other listings of the seller as the page shows them). Shipping cost is not returned (Whatnot prices it for a buyer address). ${NO_BIDS} An unknown listing is a charged 404. ${MARKET_CREDITS} ${SLOW}`,
    {
      id: z.union([z.string().min(1).max(80), z.number().int().positive()]).optional()
        .describe("Listing id (items[].id, e.g. TGlzdGluZ05vZGU6MjY5MjIwMDYwNg==) or its listing number (listing_number). Send id or url."),
      url: z.string().min(10).max(400).optional().describe("A whatnot.com/listing/<id> link, instead of id."),
      country: market(),
    },
    post("listing"),
  );

  server.tool(
    "search_whatnot_shows",
    `Search the live shows of ${SITE} By keyword (matched against show titles, tags and categories), live now or upcoming, optionally in one or more categories (tag ids from get_whatnot_categories: a top-level category or a subcategory). Returns query, status, category, sort, page_size (24), count, live_total, upcoming_total (Whatnot's counts for the query), has_more, shows [{${SHOW_ROW}}], facets {categories [{value, label, count, tag_id, children (subcategory tag ids)}], status, show_formats (auction, breaks, buy_it_now, singles, mystery_bags, as Whatnot names its show formats), languages, ship_from}. Read as a US visitor. ${FIRST} ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(200).describe("Keywords matched against show titles, tags and categories. Example: jordan."),
      status: z.enum(SHOW_STATUSES).optional().describe("live (on air now) or upcoming (scheduled). Default: both."),
      sort: z.enum(SHOW_SORTS).optional().describe("recommended (default), viewers_desc or viewers_asc."),
      category: z
        .union([
          z.string().min(1).max(20),
          z.number().int().positive(),
          z.array(z.union([z.string().min(1).max(20), z.number().int().positive()])).min(1).max(10),
        ])
        .optional()
        .describe("Category tag ids (categories[].tag_id, categories[].subcategories[].tag_id or facets.categories[].tag_id; e.g. 907 for Pokemon Cards), up to 10."),
    },
    post("shows"),
  );

  server.tool(
    "get_whatnot_category_shows",
    `The shows of one Whatnot category, as its category page lists them: live shows first; when fewer than a page are live, Whatnot fills the page with upcoming shows (each row carries its status). Returns category {name, label, tag_id, parent {name, label}}, live_total, upcoming_total (Whatnot's counts for the category), count, live_count, upcoming_count, order, has_more, shows [{${SHOW_ROW}}], sections [{title, total, count, shows}] (rows the page adds, e.g. Shop Direct from Japan), facets. For the upcoming shows of a busy category: search_whatnot_shows with its tag_id and status upcoming. Read as a US visitor. An unknown category is a charged 404. ${FIRST} ${ONE} ${SLOW}`,
    {
      category: z.string().min(2).max(200)
        .describe("A category name (categories[].name from get_whatnot_categories, e.g. pokemon_cards, sneakers_streetwear, sports_cards) or a whatnot.com/tag/<name> link."),
    },
    post("category-shows"),
  );

  server.tool(
    "get_whatnot_show",
    `One Whatnot show by id or link, as its page shows it to a visitor: id, url, title, status (live, upcoming, ...), start_time, viewers, categories, tags, seller_language (the language the seller streams in), ship_from_country, pinned_item_id, thumbnail_url, seller {username, url, rating, followers, sold_count, verified, premier_shop, badges}, shop {total (items in the show's shop), count, items [{id, url, title, subtitle, format, price, price_type, status, quantity, image_url, flash_sale}], flash_sales, giveaways} (counts and the first items as the page loads them; auction items show their starting price), notes [{text, updated_at}] (the seller's own show notes, as written), not_available. Read as a US visitor. ${NO_BIDS} An unknown show is a charged 404. ${ONE} This page takes about 10 s. ${SLOW}`,
    {
      id: z.string().min(36).max(36).optional()
        .describe("Show id (shows[].id), e.g. 21a2274f-7e60-4982-abb0-f808b6aa220f. Send id or url."),
      url: z.string().min(10).max(400).optional().describe("A whatnot.com/live/<id> link, instead of id."),
    },
    post("show"),
  );

  server.tool(
    "get_whatnot_categories",
    `The top-level categories of ${SITE} As its browse page lists them, with their subcategories: count, categories [{name (the input of get_whatnot_category_shows), label, tag_id (the category input of search_whatnot_shows), viewers (watching the category's live shows when read), url, show_count (live and upcoming shows), subcategories [{tag_id, label, show_count}]}], note. Subcategories are the ones Whatnot's show filter nests under each category (the least active can be missing). No input. ${ONE} ${SLOW}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_whatnot_seller",
    `A Whatnot seller profile by username or link: username, url, rating, review_count, followers, following, sold_count, average_ship_days, verified, premier_shop, badges, is_live, business_seller, display_name and bio (only for accounts Whatnot marks as business sellers), can_go_live. No avatars; a seller's show schedule is not returned. An unknown username is a charged 404. ${ONE} ${SLOW}`,
    userRef,
    post("seller"),
  );

  server.tool(
    "get_whatnot_seller_shop",
    `The listings in a Whatnot seller's shop by username or link: username, ${SELLER}, page_size (20), count, total (Whatnot's exact count), has_more, items [{${ITEM}}], facets. ${FIRST} An unknown username is a charged 404. ${ONE} ${SLOW}`,
    userRef,
    post("seller-shop"),
  );

  server.tool(
    "get_whatnot_seller_reviews",
    `The latest reviews of a Whatnot seller by username or link: username, seller, page_size (24), count, total (all reviews), has_more, reviews [{rating, overall, shipping, packaging, accuracy (1-5 as given), text, seller_response, reviewed_at}]. Reviewer names and handles are never returned. ${FIRST} An unknown username is a charged 404. ${ONE} ${SLOW}`,
    userRef,
    post("seller-reviews"),
  );

  server.tool(
    "search_whatnot_sellers",
    `Whatnot sellers whose username matches a query: query, page_size (24), count, accounts_left_out, has_more, sellers [{username, url, followers, sold_count, rating, review_count, is_live, badges}], note. Only accounts with sales are returned (an account without sales is a buyer and is left out). ${FIRST} ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(100).describe("Part of a seller username. Example: sneakers."),
    },
    post("seller-search"),
  );
}
