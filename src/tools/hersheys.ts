import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/hersheys.ts: The Hershey's Store (shop.hersheys.com, US, USD). 1 credit per call on
// every tool. Rules the backend enforces and zod here does not: category needs exactly one of path or url; product and
// reviews need pid or url, naming the same product; a link must be on shop.hersheys.com; filters take at most 6 facet
// ids, up to 10 values each, and never the price facet (min_price / max_price); min_price is not above max_price.
// Usually 1 to 10 s, allow 120 s; reviews 15 to 30 s, allow 180 s. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "The Hershey's Store (shop.hersheys.com, US)";
const PRICES =
  "Prices are in USD as shown by The Hershey's Store: price is what it asks now, list_price the struck price next to it (null when none is shown). promotions are the store's offers as written; an offer such as 5 for $25 is not part of price. Scavio computes no saving.";
const GRID_RETURNS =
  "filters, min_price, max_price, sort, page, page_size, total, has_more, count, items [{pid, name, brand, url, price, list_price, available, availability, badges, promotions, bag_type, cool_ship, exclusive}], facets [{id, name, options [{value, selected, min_price, max_price}]}], categories [{name, path}], notes";
const LISTS =
  "availability in a list is the store's stock line, shown only where an item cannot be bought. Past the last page items is empty and total null. A filter value the store does not know gives a charged empty list, and a filter it ignores a charged 404.";
const TIME = "Usually 1 to 10 s; allow a client timeout of 120 s.";
const REVIEWS_TIME = "Usually 15 to 30 s; allow a client timeout of 180 s.";

const filterValue = z.union([z.string().min(1).max(120), z.number()]);
const grid = {
  sort: z.enum(["customer_favorites", "best_selling", "newest", "price_asc", "price_desc"]).optional()
    .describe("The store's sorts. Omit for its own order, customer_favorites."),
  page: z.number().int().min(1).max(60).optional().describe("Page, 1-60, 36 items a page (default 1)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The store\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value as returned, or an array of them, e.g. {"by-chocolate-type": "Dark Chocolate"}. At most 6 filters; each list offers its own. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(100000).optional().describe("Lowest price in USD."),
  max_price: z.number().min(0).max(100000).optional().describe("Highest price in USD."),
};
const product = {
  pid: z.string().min(6).max(14).optional()
    .describe("items[].pid of search_hersheys or get_hersheys_category: the product's 12-digit UPC, e.g. 034000021031, or a 13-digit store number for clothing. Send pid or url."),
  url: z.string().min(20).max(1000).optional()
    .describe("Or a product link on shop.hersheys.com (items[].url)."),
};

export function registerHersheysTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/hersheys/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_hersheys",
    `What ${SITE} finds for the words typed: candy, gifts, clothing and more, 36 items a page with the store's total, its own filters (no count per option) and its five sorts. For some words (e.g. sale) the store opens a category page instead: the items are then that category's and opened_url names it. Returns store, country, currency, query, opened_url, ${GRID_RETURNS}. ${LISTS} ${PRICES} ${TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the store's search box, e.g. kisses. Required."),
      ...grid,
    },
    post("search"),
  );

  server.tool(
    "get_hersheys_category",
    `One category of ${SITE} by its path or link: a brand, a candy type, a season, gifts or the sale items, 36 items a page with the store's total, its own filters (no count per option) and its five sorts. Some categories are seasonal. Returns store, country, currency, path, url, ${GRID_RETURNS}. ${LISTS} ${PRICES} A page without products is a charged 404. ${TIME} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("categories[].path or breadcrumbs[].path of an answer, e.g. /our-brands/kisses, /holiday or /sales-offers/sale-items. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on shop.hersheys.com, such as opened_url of search_hersheys."),
      ...grid,
    },
    post("category"),
  );

  server.tool(
    "get_hersheys_product",
    `One product of ${SITE} by its UPC or link: price and struck price, the store's stock line and flag, the most one order can hold, offers, whether it can ship in cooled packaging (cool_ship), the page's bullet points and, for clothing, each size. in_stock_date is the store's expected date, given only when it is in the future. No unit counts, nutrition facts, ingredients or images. Returns store, country, currency, requested, pid, upc (null for clothing), name, brand, url, price, list_price, available, availability, in_stock_date, max_order_quantity, sizes [{size, available, price, list_price}], badges, promotions, cool_ship, exclusive, bag_type, candy_type, apparel_cut, apparel_fit, features, breadcrumbs [{name, path}], notes. ${PRICES} A product the store does not have is a charged 404. ${TIME} ${ONE}`,
    product,
    post("product"),
  );

  server.tool(
    "get_hersheys_reviews",
    `Ratings, reviews and questions of one product of ${SITE}: the totals, the first 8 reviews (most relevant first) and the first 10 questions with their answers. Later ones are not available. total_reviews also counts ratings without text, listed_reviews only the reviews with text, so a product can have a rating and no listed review. Names, ids and locations of the people who wrote them are never returned, and e-mail addresses and phone numbers in the texts are replaced. Returns store, country, currency, requested, total_reviews, listed_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, secondary_ratings_averages, question_count, answer_count, count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, product_reviewed, language, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photo_count, brand_replied_at}], questions [{id, question, details, submitted_at, answer_count, answers [{text, submitted_at, brand_answer, helpful_votes, unhelpful_votes}]}] (null when the questions did not load), notes. A product the store does not have is a charged 404. ${REVIEWS_TIME} ${ONE}`,
    product,
    post("reviews"),
  );

  server.tool(
    "get_hersheys_suggestions",
    `What the search box of ${SITE} shows for the letters typed so far: the words it proposes, brands and products with their pids. popular_searches are the store's own and do not depend on the letters. Suggested products carry no price. Returns store, country, currency, query, count, did_you_mean, popular_searches, brands, products [{pid, name, url}], notes. Send a word to search_hersheys or a pid to get_hersheys_product. ${TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("The letters typed so far, e.g. kis. Required."),
    },
    post("suggestions"),
  );
}
