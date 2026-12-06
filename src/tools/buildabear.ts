import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/buildabear.ts: Build-A-Bear Workshop (buildabear.com, the US store), US only, USD.
// 1 credit per tool. Rules the backend enforces and zod here does not: listing needs exactly one of path or url;
// product and store_availability need pid or url (if both, the same product); stores and store_availability need zip,
// or latitude and longitude together; filters are {facet attribute id: value or [values]}, ids as an answer's
// facets[].attribute gives them (not a fixed list), at most 8 ids and 10 values each, a value is never split on commas
// and may not contain "|"; min_price <= max_price. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["best_match", "best_sellers", "newest", "alphabetical", "price_desc", "price_asc"] as const;
const MAX_PAGE = 100;
const MAX_PAGE_SIZE = 48;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Build-A-Bear Workshop (buildabear.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by Build-A-Bear and was_price a struck list price shown next to it (null when none is shown); Scavio computes no discount or saving.";
const ITEM = "pid, name, url, image, price, was_price, in_stock, product_line, variant, category, badges, promo_message";
const GRID = `filters, min_price, max_price, sort, site_sort, page, page_size, total, has_more, count, items [{${ITEM}}], facets [{attribute, label, options [{value, selected}]}] (the site shows no facet counts), price_bands [{label, min_price, max_price, selected}], notes`;
const STORE = "store_id, name, address, address2, city, state, postal_code, country, latitude, longitude, phone, hours [{day, hours}], build_party";
const HOURS =
  "hours is the dated list of days the site shows for each workshop (e.g. Sun, Nov 29th: 10:00AM-6:00PM), as given: it can lag and show past dates, so read it as the usual hours by weekday. phone is the workshop's published business number. The US store's finder also lists Canadian workshops, returned as listed with their country.";
const SLOW = "Most answers take 1 to 8 s; a page of 48 can take 20 s or more. Allow a client timeout of 180 s.";
const TIMEOUT = "Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the US Build-A-Bear store, prices in USD. No other market is offered.");
const pid = z.string().regex(/^\d{5,8}(?:_\d{5,8}){0,5}$/).optional()
  .describe("A Build-A-Bear product id as a string, keeping the leading zeros: items[].pid of search or listing, or the id ending a product link, e.g. 028682. A gift set id joins several ids with underscores, e.g. 35078_35060. Send pid or url.");
const productUrl = z.string().min(20).max(500).optional()
  .describe("Or a product link, e.g. https://www.buildabear.com/disney-stitch-plush/028682.html.");
const filterValue = z.union([z.string().min(1).max(100), z.array(z.string().min(1).max(100)).min(1).max(10)]);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("best_match, best_sellers, newest, alphabetical, price_desc or price_asc (the site's six sorts). Omitted: the site's default order."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional()
    .describe(`Items per page, 1-${MAX_PAGE_SIZE} (default 12, the site's own page).`),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The site\'s own refinements: an answer\'s facets[].attribute (e.g. color, filtersAnimal, filtersCharacters, filtersOccasion) to one options[].value or an array of up to 10 values, at most 8 ids, e.g. {"color": "Pink", "filtersAnimal": ["Teddy Bears", "Bunnies"]}. Several values of one id match any of them. A value with a comma is one value, never split; send several values as an array.'),
  min_price: z.number().min(0).max(10000).optional().describe("Minimum price in USD (a price band's min_price)."),
  max_price: z.number().min(0).max(10000).optional().describe("Maximum price in USD (a price band's max_price)."),
};

const placeFields = {
  zip: z.string().regex(/^\d{5}(-\d{4})?$/).optional()
    .describe("A 5-digit US ZIP code, e.g. 63103 (placed at its center point). Send zip, or latitude and longitude."),
  latitude: z.number().min(-90).max(90).optional()
    .describe("Or a point: latitude (with longitude), e.g. 43.6532 for Toronto (a place outside the US)."),
  longitude: z.number().min(-180).max(180).optional().describe("Longitude (with latitude), e.g. -79.3832."),
  radius: z.union([z.literal(15), z.literal(30), z.literal(50)]).optional()
    .describe("Miles: 15, 30 (default) or 50, the store picker's own options."),
  country,
};

export function registerBuildabearTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/buildabear/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_buildabear",
    `Keyword search on ${SITE} The site's six sorts, filters as facet attribute ids from an answer, min_price / max_price; up to ${MAX_PAGE_SIZE} per page (12 by default). The site sends some keywords (a character or collection) to its listing page: redirected_to names it and the items are that page's, with your sort, filters and page re-applied. Returns ${ECHO}, query, redirected_to, product (when the keyword goes straight to one product), ${GRID}. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. unicorn. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_buildabear_listing",
    `The items of one listing page (a category, character or collection page, /new-arrivals or /sale) on ${SITE} Same filters, sorts and paging as search_buildabear. A path the site moves elsewhere answers with redirected_to. Returns ${ECHO}, path, redirected_to, canonical_url, ${GRID}. ${PRICES} A path that is not a listing is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A listing path from get_buildabear_categories, e.g. /stuffed-animals, /sale, /new-arrivals or /stuffed-animals/shop-by-character/stitch. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.buildabear.com/sale (its own filters, price band and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("listing"),
  );

  server.tool(
    "get_buildabear_product",
    `One product as its product page loads it on ${SITE} Returns ${ECHO}, requested_pid, pid, name, url, product_type (standard or bundle), upc, mpn, sku, product_brand, price, was_price, availability (the page's own stock word), availability_messages, in_stock_date, available, ready_to_order, online, online_only, available_for_in_store_pickup, sellable_in_store, min_quantity, max_quantity, badge, rating (average only), color, eye_color, friend_height, specs, filter_attributes, bundle_items [{pid, name, url, price, was_price, available, availability_messages}] (a gift set's parts, each with its own price as shown), promotions [{name, details, scope}] (the site's own offers, never applied to a price), options, features, shipping_rate, breadcrumbs, faqs, images, notes. ${PRICES} The site shows no unit counts; reviews are not available. A dead id is a charged 404. ${TIMEOUT} ${ONE}`,
    { pid, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_buildabear_stores",
    `Build-A-Bear Workshop locations near a US ZIP code or a point, nearest first, on ${SITE} Returns ${ECHO}, zip, latitude, longitude, radius_miles, count, stores [{${STORE}}], notes. build_party is the site's own party flag for the workshop. ${HOURS} ${TIMEOUT} ${ONE}`,
    placeFields,
    post("stores"),
  );

  server.tool(
    "get_buildabear_store_availability",
    `Which workshops near a US ZIP code or a point have one product, as the site's store picker shows it, on ${SITE} Yes or no per workshop only: the site shows no unit counts (checked for a quantity of 1). Returns ${ECHO}, pid, zip, latitude, longitude, radius_miles, nearby_store_count, in_stock_count, count, in_stock_at [{${STORE}, in_stock}], not_in_stock_at [{store_id, name, in_stock}], notes. A workshop listed as having the item may still sell out. Send a gift set's own id for the set, or a bundle item's id for one piece. ${HOURS} ${TIMEOUT} ${ONE}`,
    { pid, url: productUrl, ...placeFields },
    post("store-availability"),
  );

  server.tool(
    "get_buildabear_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count, did_you_mean [{text, url}] (a spelling the site offers), products [{pid, name, url, image, price}], notes. Send a pid to get_buildabear_product. ${TIMEOUT} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. stitch. Required."),
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_buildabear_categories",
    `The site menu of ${SITE} Returns ${ECHO}, section_count, category_count, categories [{name, category_id, path, url, children}] (top sections with their columns and links), notes. A path goes to get_buildabear_listing. ${TIMEOUT} ${ONE}`,
    { country },
    post("categories"),
  );
}
