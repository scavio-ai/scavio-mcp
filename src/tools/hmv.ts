import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/hmv.ts: HMV (hmv.com), the UK music, film and pop-culture retailer. One market, the
// United Kingdom in GBP: country is gb only, so it is left out here. Three tools, 1 credit each. search / category: 24
// items a page (HMV_PER_PAGE), page 1 to 500 (HMV_MAX_PAGE), sorts HMV_SORTS (default relevance = the site's own order);
// no filters. category: exactly one of category (a path after /store/, 1 to 4 segments) or url. product: exactly one of
// url or path (department/format/slug, 3 segments). Rules the backend enforces and zod here does not: the path segment
// pattern, reserved top segments, the link host; sort aliases are accepted there. A page past the last, an unknown
// listing or item is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc", "release_date", "best_sellers"] as const;

const SITE = "HMV (hmv.com), the UK music, film and pop-culture retailer";
const MARKET = "One market: the United Kingdom, prices in GBP.";
const PRICES =
  'Prices are as shown on hmv.com: the price, the offer badge the site prints (promotion, e.g. 3 For £50 4K Ultra HD, with its promotion page) and the "Was" price (was_price) only where the badge prints one ("Was £14.99 Now £7.99"); savings are never computed.';
const ITEM =
  "{product_id, sku_number, name, artist, url, department, format, release_date, release_date_label, image, price, availability, stock_label, ships_to, promotion {label, url}, was_price}";
const LISTING_RETURNS = `page_type, name, category, url, page, per_page, sort, total, pages, count, has_next_page, items [${ITEM}], notes`;
const LISTING_LIMITS =
  "24 items a page (the site's page size) and at most 500 pages; total is the site's own count of matching items. availability is the item's status as the page gives it (InStock, OutOfStock, PreOrder, BackOrder); stock_label the line shown on a card (e.g. Sold out); ships_to the countries the site says the item ships to (ISO codes as shown, e.g. GBR, IRL). The site's filters are not offered.";
const NEXT = "Send items[].url to get_hmv_product for the barcode, the Details list, the alternative formats and the track listing.";
const TIME = "Usually 3 to 9 s; allow 45 s.";
const SLOW = "Allow a client timeout of at least 45 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with HMV.";

const page = z.number().int().min(1).max(500).optional()
  .describe("Page number, 1 (default) to 500; 24 items a page.");
const sort = z.enum(SORTS).optional()
  .describe("relevance (the site's own order, the default), price_asc, price_desc, release_date or best_sellers.");

export function registerHmvTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/hmv/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_hmv",
    `One page of ${SITE} search results for keywords (a title, an artist, a film or a kind of item): every item the results page lists with its name, artist, format (vinyl, CD, 4K Ultra HD Blu-ray, merchandise), price, availability, release date where the card shows one, the countries it ships to and the offer badge as shown. Sorted by relevance (the site's own order, the default), price, release date or best sellers. ${MARKET} Returns store, country, currency, site, query, ${LISTING_RETURNS}. ${LISTING_LIMITS} Where the site opens an artist page for a keyword, the answer is that page's list, with page_type artist. A search that matches nothing is an empty answer (charged); a page past the last is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box: a title, an artist, a film or a kind of item, e.g. star wars."),
      page,
      sort,
    },
    post("search"),
  );

  server.tool(
    "get_hmv_category",
    `One ${SITE} listing page by its path or link (an artist page such as artists/oasis, the music pre-orders list, a promotion list such as coloured vinyl): the items it lists with the same fields as search_hmv, sorted by relevance (the site's own order, the default), price, release date or best sellers. ${MARKET} Returns store, country, currency, site, ${LISTING_RETURNS}. ${LISTING_LIMITS} An item's promotion.url is a listing link to send here. A path without a product list, or a page past the last, is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(400).optional()
        .describe("A listing path as the site's links name it after /store/, e.g. artists/taylor-swift, music/all-music-pre-orders or promotions/colouredvinyl. Send category or url."),
      url: z.string().min(16).max(1000).optional()
        .describe("An HMV listing link, e.g. https://hmv.com/store/artists/oasis (an artist page, a pre-orders or promotion list; promotion.url gives them). Send url or category."),
      page,
      sort,
    },
    post("category"),
  );

  server.tool(
    "get_hmv_product",
    `One item of ${SITE} by link or path: name, artist, department, format, the price and offer badge as shown, availability (in stock, out of stock, pre-order, back order) and release date with the date as shown (pre-orders included), the countries it ships to, barcode, the Details list (released, category, studio or label, format, certification, barcode, region, duration, extras), the alternative formats the page links with their prices, the track listing by disc where the page shows it, and images. ${MARKET} Returns store, country, currency, site, product_id, sku_number, name, artist, url, department, format, price, availability, release_date, release_date_label, ships_to, promotion, was_price, barcode, details [{name, value}], alternative_formats [{format, price, url}], track_listing [{disc, tracks [{number, title, artist}]}], images, notes. Send an alternative_formats[].url as url for that format. Review texts and per-destination prices are not returned. An unknown item is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(16).max(1000).optional()
        .describe("An HMV product link as items[].url gives it, e.g. https://hmv.com/store/music/vinyl/knebworth-1996. Send url or path."),
      path: z.string().min(5).max(400).optional()
        .describe("The product link's path after /store/ (department/format/name), e.g. music/vinyl/knebworth-1996. Send path or url."),
    },
    post("product"),
  );
}
