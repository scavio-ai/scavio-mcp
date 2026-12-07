import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/disneystore.ts: Disney Store (disneystore.com, the US store), US only, USD. 1 credit
// per tool. Rules the backend enforces and zod here does not: listing needs exactly one of path or url; product,
// availability and reviews need pid or url (if both, the same product); filters are {name: value or [values]}, at
// most 6 names and 10 values each, a value is never split on commas and may not contain "|"; options (availability)
// only with a master id (ending in M), at most 4 attributes; min_price <= max_price. No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const SORTS = ["most_popular", "newest", "price_asc", "price_desc"] as const;
const FILTERS = ["product_type", "character", "franchise", "movie_show", "gender", "age", "size", "brand", "toys_by_age", "department"] as const;
const MAX_PAGE = 200;
const MAX_PAGE_SIZE = 48;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Disney Store (disneystore.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by Disney Store, price_max the high end when the site shows a price range, was_price the struck original price shown next to it (null when none is shown); Scavio computes no discount or saving.";
const ITEM =
  "pid, name, url, image, price, price_max, was_price, rating, review_count, badges, callout, product_brand, availability, category {id, name}, characters, target_ages";
const GRID = `filters, on_sale, min_price, max_price, sort, site_sort, page, page_size, total, has_more, count, items [{${ITEM}}], facets [{name, label, options [{value, count, selected}]}], price_range {min, max}, notes`;
const SLOW = "A page of 48 can take about 30 s. Allow a client timeout of 180 s.";
const TIMEOUT = "Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the US Disney Store, prices in USD. No other market is offered.");
const pid = z.string().regex(/^\d{6,16}[Mm]?$/).optional()
  .describe("A Disney Store product id, case-sensitive: items[].pid of search, an options[].values[].variant_id of get_disneystore_product, or the number ending a product link, e.g. 415131166349. A master id ends in M (e.g. 5201058381487M). Send pid or url.");
const productUrl = z.string().min(20).max(500).optional()
  .describe("Or a product link, e.g. https://www.disneystore.com/stitch-gingerbread-plush-lilo-and-stitch-12-415131166349.html.");
const filterValue = z.union([z.string().min(1).max(100), z.array(z.string().min(1).max(100)).min(1).max(10)]);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("most_popular, newest, price_asc or price_desc (the site's four sorts). Omitted: the site's default order."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe("Page, from 1."),
  page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional()
    .describe(`Items per page, 1-${MAX_PAGE_SIZE} (default 24, the site's own page).`),
  filters: z.record(z.string(), filterValue).optional()
    .describe(`Filters as name to one value or an array of up to 10 values, at most 6 names: ${FILTERS.join(", ")}, e.g. {"character": "Stitch", "product_type": ["Plush", "Pajamas"]}. A value with a comma (e.g. "Cars, Trains & RC Toys") is one value, never split; send several values as an array. Values come from an answer's facets[].options[].value.`),
  on_sale: z.boolean().optional().describe("true: items the site marks as on sale only."),
  min_price: z.number().min(0).max(100000).optional().describe("Minimum price in USD."),
  max_price: z.number().min(0).max(100000).optional().describe("Maximum price in USD."),
};

export function registerDisneystoreTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/disneystore/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_disneystore",
    `Keyword search on ${SITE} Filters: ${FILTERS.join(", ")}, on_sale and min_price / max_price; the site's four sorts; up to ${MAX_PAGE_SIZE} per page (24 by default). The site sends some keywords to a character, brand or category page: redirected_to names it and the items are that page's, with the sort kept. Returns ${ECHO}, query, redirected_to, product (when the keyword goes straight to one product), ${GRID}. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. lightsaber. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_disneystore_listing",
    `The items of one listing page (a category, brand, character, franchise or movie page, or /sale/) on ${SITE} Same filters, sorts and paging as search_disneystore. A guessed path the site moves elsewhere answers with redirected_to. Returns ${ECHO}, path, redirected_to, canonical_url, ${GRID}. ${PRICES} A path that is not a listing is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A listing path: a category from get_disneystore_categories, a brand, character, franchise or movie page from get_disneystore_suggestions (e.g. /brands/loungefly/, /characters/disney/stitch/), or /sale/. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.disneystore.com/sale/ (its own filters, price band and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("listing"),
  );

  server.tool(
    "get_disneystore_product",
    `One product page on ${SITE} Returns ${ECHO}, pid, page_pid, name, url, product_brand, item_number, price, price_max, was_price, availability (the page's own stock word), rating, review_count, badges, breadcrumbs [{name, url}], options [{attribute, label, values [{value, variant_id, price, url, selectable}]}], variant_count, max_quantity, quantity_limit, details, features, safety_warnings, images, notes. ${PRICES} For the sale end date, pre-order / back-order / low-stock flags and promotions call get_disneystore_availability. Ids are case-sensitive (a master id ends in M). A dead id is a charged 404. ${TIMEOUT} ${ONE}`,
    { pid, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_disneystore_availability",
    `Price and stock flags of one product or variant as the product page itself loads them, on ${SITE} Returns ${ECHO}, requested_pid, options_requested, pid, product_type, master_id, name, url, price, was_price, price_starts_at, price_ends_at (the date the shown price ends, e.g. a sale's end date, when the site gives one), available, online, ready_to_order, sold_out, availability_messages, low_stock, pre_order, back_order, in_stock_date, max_quantity, quantity_limit, promotions [{name, text, callout}] (the site's own text, never applied to a price), options [{attribute, label, values [{value, label, selected, selectable, notify_me}]}], drop_ship, drop_ship_days, gift_wrappable, gated, restricted, shipping_restrictions, shipping_message, notes. Flags only: the site shows no unit counts. For a master id send options (e.g. {"size": "M"}) or a variant id. ${PRICES} The site does not answer for a dead id: that is an uncharged 502 after about 40 s (check the id with get_disneystore_product). ${TIMEOUT} ${ONE}`,
    {
      pid,
      url: productUrl,
      options: z.record(z.string(), z.string().min(1).max(60)).optional()
        .describe('For a master id (ending in M) only: the size / color to price, as get_disneystore_product options[].attribute to values[].value, e.g. {"size": "M"}. At most 4 attributes.'),
      country,
    },
    post("availability"),
  );

  server.tool(
    "get_disneystore_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count, term_count, product_count, terms [{text, in, kind, path, url}], products [{${ITEM}}], notes. A term of kind listing goes to get_disneystore_listing with its path. ${TIMEOUT} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. stitch. Required."),
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_disneystore_reviews",
    `The newest reviews of one product (up to 8: the first page the product page shows; older reviews are not offered) with its review statistics, on ${SITE} Returns ${ECHO}, pid, review_product_id, total_reviews, text_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, secondary_ratings_averages, question_count, answer_count, upcs, count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photos, brand_response}], notes. No reviewer names, nicknames or locations. Slow: answers take 15 to 60 s; allow a client timeout of 180 s. A dead id is a charged 404. ${ONE}`,
    { pid, url: productUrl, country },
    post("reviews"),
  );

  server.tool(
    "get_disneystore_categories",
    `The site menu of ${SITE} Returns ${ECHO}, section_count, category_count, categories [{name, path, url, links [{name, path, url, group}]}], notes. A path goes to get_disneystore_listing; a link with path null carries the site's own filters (e.g. a price band): send its url to get_disneystore_listing. ${TIMEOUT} ${ONE}`,
    { country },
    post("categories"),
  );
}
