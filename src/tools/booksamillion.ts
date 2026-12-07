import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/booksamillion.ts: Books-A-Million (booksamillion.com, the US bookstore chain), US
// only, USD. 1 credit per tool. Rules the backend enforces and zod here does not: product, store stock and reviews need
// id or url (if both, the same product; an ISBN-10 is sent as its ISBN-13); lists needs list or url (not both); filters
// are {facet, value} objects exactly as facets[].values[].filter gives them, at most 6, one value per facet (values can
// contain commas and are never split); deals refuses a product_type filter (it is the Bargains product type already).
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "bestseller", "release_date", "price_asc", "price_desc"] as const;
const MAX_PAGE = 500;
const MAX_FILTERS = 6;
const MAX_REVIEWS_PAGE = 200;
const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Books-A-Million (booksamillion.com, the US bookstore chain), US only, prices in USD.";
const PRICES =
  "Prices are Books-A-Million's own in USD, as its site shows them; online and in-store prices can differ for the same item. Scavio computes no discount or saving.";
const ITEM =
  "position, id, isbn13, title, format, authors, availability_text, availability_detail (online availability as shown), price (online price), retail_price (the struck-through retail price, when shown), publish_date, url, image";
const LIST = `retailer, country, currency, query, page, page_size (20), total, total_capped, total_pages, has_more, count, sort, filters_applied, in_stores_only, items [{${ITEM}}], facets [{name, facet, values [{value, label, count, filter}]}] (send a filter back in filters), notes. The site counts at most 10,000 results: total_capped is true when total hit that cap.`;
const STORE =
  "store_id, name, short_name, address {line1, line2, city, state, postal_code, country}, latitude, longitude, phone, hours, time_zone, distance_mi";
const LOCATOR =
  "Stores within 50 miles of the ZIP, nearest first, as the site's store locator lists them. total_results is the locator's own count within 50 miles; the locator lists at most 5 stores even when it counts more (count is the number listed).";
const SLOW = "Answers usually take 3 to 25 s, sometimes longer. Allow a client timeout of 180 s.";

const id = z.string().min(9).max(20).optional()
  .describe("A Books-A-Million product id: an ISBN-13 or ISBN-10 for books (e.g. 9780441172719), or the id in a product link (items[].id, e.g. K9337369057699 for a movie). Send id or url.");
const url = z.string().min(10).max(600).optional()
  .describe("Or a booksamillion.com product link (items[].url), e.g. https://www.booksamillion.com/p/Dune/Frank-Herbert/9780441172719.");
const zip = z.string().min(5).max(10).describe("A 5-digit US ZIP code, e.g. 35203. Required.");

const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}, 20 items a page.`),
  sort: z.enum(SORTS).optional()
    .describe("relevance, bestseller, release_date, price_asc or price_desc: the site's sort menu."),
  filters: z.array(z.object({ facet: z.string().min(2).max(40), value: z.string().min(1).max(120) })).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} filters, one value per facet, each an object exactly as an earlier answer gives it in facets[].values[].filter, e.g. [{"facet": "product_type", "value": "Books"}, {"facet": "authors", "value": "Frost, Mark"}]. Facets include product_type, bisac_descriptions (subject), authors, binding (format), series, our_price (price range), age_range, content_lang and new_releases. Keep each value whole (a value can contain a comma).`),
  in_stores_only: z.boolean().optional()
    .describe('true: only items the site marks as available in its stores (its "Available In Stores" switch). It does not say which store: use get_booksamillion_store_stock.'),
};

export function registerBooksamillionTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/booksamillion/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_booksamillion",
    `Search ${SITE} Keywords, a title, an author or an ISBN; sorted (relevance, bestselling, release date, price), filtered (product type, subject, author, format, series, price range, age range, language, new releases, available in stores) and paged (20 a page, pages up to ${MAX_PAGE}). Returns ${LIST} ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(120).describe("Keywords, a title, an author or an ISBN, e.g. dune. Required."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_booksamillion_deals",
    `Bargain books on ${SITE} The site's search filtered to its Bargains product type (the same answer as search_booksamillion with the filter {"facet": "product_type", "value": "Bargains"}), bestselling first unless sort says otherwise, with the retail price struck through as shown. Sorted, filtered (subject, format, author) and paged like search_booksamillion; a product_type filter is refused here. Returns ${LIST} ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(120).optional()
        .describe('Optional keywords within the bargain books (default "Bargains", as the site\'s own bargain links search).'),
      ...listShape,
    },
    post("deals"),
  );

  server.tool(
    "get_booksamillion_product",
    `One Books-A-Million product by id (ISBN-13, ISBN-10 or the site's id) or link on ${SITE} Returns requested_id, id, title, authors, format, image, url, our_price (the price shown), online_price, store_price (in its stores), club_price (the Millionaire's Club member price), retail_price, savings_pct, savings_amt, club_savings_pct, club_savings_amt (the site's own savings figures, as shown), price_text, retail_price_text, saving_text, promotions, notices, availability_text (online availability), isbn13, isbn10, upc, publisher, publish_date, release_date, dimensions, shipping_weight, page_count, details [{name, value}], other_formats [{format, id, price, url, current}], marketplace_text, categories [{path, subject}] (send subject as a bisac_descriptions filter), notes. A price is null when the page gives none. ${PRICES} An unknown product is a charged 404. ${SLOW} ${ONE}`,
    { id, url },
    post("product"),
  );

  server.tool(
    "get_booksamillion_store_stock",
    `Copies on hand at the Books-A-Million stores within 50 miles of a US ZIP for one product (ISBN-13, ISBN-10 or the site's id), as the product page's In-Store Pickup check shows them, on ${SITE} Returns requested_id, id, zip, radius_mi, product {pid, sku, title, authors, retail_price, page_count, publish_date, is_isbn, url, image}, total_results, count, stores_with_units, stores [{${STORE}, availability, availability_details, units_on_hand}], notes. units_on_hand is the exact count the check shows for each store (not a guarantee a copy is on the shelf); availability is its own status line (e.g. IN STOCK, LIMITED STOCK, OUT OF STOCK). For some non-book items the site shows no unit counts: units_on_hand is null and availability is the status it gives. ${LOCATOR} Store prices can differ from online prices (get_booksamillion_product gives store_price). An unknown product or ZIP is a charged 404. Answers usually take 3 to 15 s, sometimes up to 50 s. Allow a client timeout of 180 s. ${ONE}`,
    { id, url, zip },
    post("store-stock"),
  );

  server.tool(
    "get_booksamillion_stores",
    `Books-A-Million stores near a US ZIP on ${SITE} Returns zip, radius_mi, total_results, count, stores [{${STORE}}], notes. ${LOCATOR} Name, address, phone and hours are the store's published details as shown. A ZIP with no store within 50 miles answers with count 0 and is charged; an unknown ZIP is a charged 404. Answers usually take 3 to 15 s, sometimes up to 50 s. Allow a client timeout of 180 s. ${ONE}`,
    { zip },
    post("stores"),
  );

  server.tool(
    "get_booksamillion_list",
    `One Books-A-Million curated list (bestsellers, coming soon, staff and seasonal picks) by name or link, every item in the site's order, on ${SITE} Returns list, url, name, heading, count, items [{position, id, title, authors, format, price, saving_text (the list's saving badge as shown, e.g. Save 18%), url, image}], notes. ${PRICES} An unknown list is a charged 404. ${SLOW} ${ONE}`,
    {
      list: z.string().min(1).max(60).optional()
        .describe('A list name as the site\'s links write it (features?cat=<list>), e.g. bestfiction, bestnonfiction, bestkids, bestteen, upcoming-kids, upcoming-teen, manga-boxed. Send list or url.'),
      url: z.string().min(10).max(600).optional()
        .describe("Or a booksamillion.com list link, e.g. https://www.booksamillion.com/features?cat=bestfiction."),
    },
    post("lists"),
  );

  server.tool(
    "get_booksamillion_reviews",
    `Customer reviews of one Books-A-Million product (ISBN-13, ISBN-10 or the site's id), 10 a page, newest first, on ${SITE} Returns requested_id, id, page, page_size, total, total_pages, has_more, count, summary {average_rating, rating_count, review_count, rating_histogram, recommended_ratio, tags}, reviews [{review_id, rating, title, text, created_at, would_recommend, verified_buyer, staff_reviewer, disclosure, helpful_votes, not_helpful_votes, photo_count}], notes. verified_buyer and staff_reviewer are the site's own badges. No reviewer names, nicknames, places or photos (photo_count only). An unknown product is a charged 404. Answers usually take 20 to 35 s. Allow a client timeout of 180 s. ${ONE}`,
    {
      id,
      url,
      page: z.number().int().min(1).max(MAX_REVIEWS_PAGE).optional().describe(`Review page, 1-${MAX_REVIEWS_PAGE}, 10 reviews a page.`),
    },
    post("reviews"),
  );
}
