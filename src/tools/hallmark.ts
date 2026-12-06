import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/hallmark.ts: Hallmark (hallmark.com, the US store), US only, USD. 1 credit per tool.
// Rules the backend enforces and zod here does not: listing needs exactly one of path or url; product,
// store_availability and reviews need pid or url (if both, the same product); stores and store_availability need zip,
// or latitude and longitude together; filters are {refinement id: value or [values]}, ids as an answer's
// facets[].attribute gives them (not a fixed list; spaces and capitals kept, e.g. "Customer Rating"), at most 8 ids and
// 10 values each; a value is sent exactly as facets[].options[].value gives it (never decoded, never split on commas)
// and may not contain "|"; min_price <= max_price. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["featured", "best_sellers", "newest", "top_rated", "price_asc", "price_desc", "our_picks", "trending"] as const;
const REVIEW_SORTS = ["newest", "rating_desc", "rating_asc", "most_helpful"] as const;
const MAX_PAGE = 100;
const MAX_PAGE_SIZE = 99;
const MAX_STORE_PAGE = 10;
const MAX_REVIEW_PAGE = 250;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Hallmark (hallmark.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by Hallmark and was_price a struck price shown next to it (null when none is shown); Scavio computes no discount or saving. Member prices are not offered.";
const UNITS =
  "units_available_online is the site's own figure for the units available online, as given by Hallmark (never derived or totalled by Scavio); availability is the site's own stock words (e.g. In Stock, Pre-Order, Only 2 left).";
const ITEM =
  "pid, name, url, image, price, was_price, availability, units_available_online, rating, review_count, badges, highlight, product_line, personalization, category, subcategory, promo_message";
const GRID = `filters, min_price, max_price, sort, site_sort, page, page_size, total, has_more, count, items [{${ITEM}}], facets [{attribute, label, options [{value, label, count, selected}]}] (count is the site's own), price_bands [{label, min_price, max_price, count, selected}], notes`;
const STORE =
  "store_id, name, address, address2, city, state, postal_code, country, latitude, longitude, distance, phone, hours [{day, hours}], store_pickup, ship_to_store";
const STORES_NOTE =
  "Stores are in the order the site lists them (nearest first), 8 per page, within the radius the site itself uses for the point (radius_miles; there is no radius input); send page for the next 8 while has_more is true. Most are independently owned Hallmark Gold Crown stores: name and phone are each store's published business details. hours is the site's weekly list, as given; store_pickup and ship_to_store are the site's own flags. A ZIP is placed at its center point.";
const SLOW = "Most answers take 2 to 9 s; a page of 99 can take 10 s or more. Allow a client timeout of 180 s.";
const TIMEOUT = "Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the US Hallmark store, prices in USD. No other market is offered.");
const pid = z.string().regex(/^[A-Za-z0-9]{4,24}$/).optional()
  .describe("A Hallmark item number: items[].pid of search or listing, or the code ending a product link, e.g. 5QXR8102. Send pid or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.hallmark.com/ornaments/keepsake-ornaments/sweet-decade-2026-ornament-5QXR8102.html.");
const filterValue = z.union([z.string().min(1).max(120), z.array(z.string().min(1).max(120)).min(1).max(10)]);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("featured, best_sellers, newest, top_rated, price_asc, price_desc, our_picks or trending (the site's eight sorts). Omitted: the site's default order."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional()
    .describe(`Items per page, 1-${MAX_PAGE_SIZE} (default ${MAX_PAGE_SIZE}, the site's own page).`),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The site\'s own refinements: an answer\'s facets[].attribute (e.g. occasion, recipient, characters, Customer Rating; spaces and capitals kept) to one options[].value or an array of up to 10 values, at most 8 ids, e.g. {"occasion": "Birthday", "recipient": ["For%20Her", "For%20Him"]}. Send each value exactly as options[].value gives it: some carry the site\'s own encoding (e.g. For%20Her), so never decode them, and a value with a comma (e.g. 4,5) is one value, never split. Several values of one id match any of them.'),
  min_price: z.number().min(0).max(10000).optional().describe("Minimum price in USD (a price band's min_price)."),
  max_price: z.number().min(0).max(10000).optional().describe("Maximum price in USD (a price band's max_price)."),
};

const placeFields = {
  zip: z.string().regex(/^\d{5}(-\d{4})?$/).optional()
    .describe("A 5-digit US ZIP code, e.g. 64108 (placed at its center point). Send zip, or latitude and longitude."),
  latitude: z.number().min(-90).max(90).optional().describe("Or a point: latitude (with longitude), e.g. 39.085."),
  longitude: z.number().min(-180).max(180).optional().describe("Longitude (with latitude), e.g. -94.586."),
  page: z.number().int().min(1).max(MAX_STORE_PAGE).optional().describe(`Page of 8 stores, 1-${MAX_STORE_PAGE}.`),
  country,
};

export function registerHallmarkTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/hallmark/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_hallmark",
    `Keyword or item number search on ${SITE} The site's eight sorts, filters as refinement ids from an answer's facets, min_price / max_price; up to ${MAX_PAGE_SIZE} per page (${MAX_PAGE_SIZE} by default). The site sends some keywords to a listing page: redirected_to names it and the items are that page's, with your sort, filters and page re-applied. An item number can go straight to its product: product {pid, url} names it (send the pid to get_hallmark_product). Returns ${ECHO}, query, redirected_to, product, ${GRID}. ${PRICES} ${UNITS} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords or an item number, e.g. keepsake ornament. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_hallmark_listing",
    `The items of one listing page (a category, collection or theme page, /sale/, or a pre-order listing) on ${SITE} Same filters, sorts and paging as search_hallmark. A path the site moves elsewhere answers with redirected_to. Returns ${ECHO}, path, redirected_to, canonical_url, ${GRID}. ${PRICES} ${UNITS} A path that is not a listing is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A listing path from get_hallmark_categories, e.g. /sale/, /christmas/ or /ornaments/keepsake-ornaments/. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. a url from get_hallmark_categories (its own filters, price band and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("listing"),
  );

  server.tool(
    "get_hallmark_product",
    `One product as its product page loads it on ${SITE} Returns ${ECHO}, requested_pid, pid, name, url, brand, category, subcategory, price, was_price, discount_percent (the site's own percent, as shown), availability_messages, low_stock_message (the site's own words, e.g. Only 475 left), availability_statement, in_stock_date, units_available_online, max_qty_allowed, availability_levels {in_stock, pre_order, back_order, not_available}, available, ready_to_order, online, pre_order, coming_soon, out_of_stock, in_store_only, final_sale, keepsake, club_members_only, hallmark_plus_exclusive, min_order_quantity, max_order_quantity, delivery_options [{id, name, arrives, disabled}] (the delivery estimate as shown), store_pickup_offered, badges, highlight, product_line, personalization, rating, review_count, specs [{name, value}], package, related_pids, images, notes. ${PRICES} units_available_online and low_stock_message are the site's own figures, as given. Store status near a place is get_hallmark_store_availability. A dead item number is a charged 404. ${TIMEOUT} ${ONE}`,
    { pid, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_hallmark_stores",
    `Hallmark stores near a US ZIP code or a point, as the site's store picker lists them, on ${SITE} Returns ${ECHO}, zip, latitude, longitude, page, radius_miles, page_size, has_more, count, stores [{${STORE}}], notes. ${STORES_NOTE} ${TIMEOUT} ${ONE}`,
    placeFields,
    post("stores"),
  );

  server.tool(
    "get_hallmark_store_availability",
    `One product's status at the stores near a US ZIP code or a point, as the site's store picker shows it, on ${SITE} Returns ${ECHO}, pid, zip, latitude, longitude, page, radius_miles, page_size, has_more, count, stores [{${STORE}, product {status, label, in_stock}}], notes. status is the site's own code (instock, outofstock, availableSTS = ships to the store, call = call the store, or a low-stock code) and label its own words (e.g. In stock, Out of stock, Ships to store with its dates, Call for availability, Only 4 left). Status only: no unit counts per store beyond the site's own low-stock words. An item number the store picker does not know gets no answer from it (an uncharged error): check it with get_hallmark_product. ${STORES_NOTE} ${TIMEOUT} ${ONE}`,
    { pid, url: productUrl, ...placeFields },
    post("store-availability"),
  );

  server.tool(
    "get_hallmark_reviews",
    `One product's reviews as its review list shows them on ${SITE} 4 per page (the site's own page size), newest first or sorted by rating or helpfulness. Returns ${ECHO}, pid, sort, page, page_size, has_more, count, reviews [{review_id, rating, title, text, date, bought_for, helpful_votes, unhelpful_votes, photo_count, sweepstakes_entry}], notes. bought_for is who the reviewer said the item was for, as shown; sweepstakes_entry is the site's own flag. Reviewer names are never returned. The total review count and the average rating are on get_hallmark_product. A dead item number is a charged 404. ${TIMEOUT} ${ONE}`,
    {
      pid,
      url: productUrl,
      sort: z.enum(REVIEW_SORTS).optional().describe("newest (default), rating_desc, rating_asc or most_helpful."),
      page: z.number().int().min(1).max(MAX_REVIEW_PAGE).optional().describe(`Page of 4 reviews, 1-${MAX_REVIEW_PAGE}.`),
      country,
    },
    post("reviews"),
  );

  server.tool(
    "get_hallmark_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count (products), phrases (completions), products [{pid, name, url, image, price, was_price}] (price as shown by Hallmark), categories [{name, path, url}], brands, popular_searches (the box's own), notes. Send a pid to get_hallmark_product and a path to get_hallmark_listing. ${TIMEOUT} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. snoopy. Required."),
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_hallmark_categories",
    `The site menu of ${SITE} Returns ${ECHO}, section_count, category_count, categories [{name, path, url, groups [{name, links [{name, path, url, filters}]}]}] (top sections with their headed groups and links; a link's filters are its own refinements, ready for the listing tool's filters), notes. A link's url or path goes to get_hallmark_listing. ${TIMEOUT} ${ONE}`,
    { country },
    post("categories"),
  );
}
