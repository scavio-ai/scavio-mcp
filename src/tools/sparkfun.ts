import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/sparkfun.ts: SparkFun Electronics' own online store (development boards, sensors,
// GNSS / RTK, kits, parts), one US store, USD. 1 credit on every tool. search and category: per_page 12, 24 (default),
// 36 or 48 (SF_PAGE_SIZES), page 1 to 200 (SF_MAX_PAGE), sorts SF_SEARCH_SORTS (relevance = default) and
// SF_CATEGORY_SORTS (position = default), up to 8 filter ids (SF_MAX_FILTERS) from facets[].values[].id. Rules the
// backend enforces and zod here does not: sort aliases; filter ids are sf_<key>=<number>; the query needs letters or
// digits; category is a path or a store category link; product takes url or slug (url wins), the url a store product
// page. country is us only, so it is left out here. An unknown category or product is a charged 404. One backend time
// constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SEARCH_SORTS = ["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "newest", "oldest"] as const;
const CATEGORY_SORTS = ["position", "name_asc", "name_desc", "price_asc", "price_desc", "newest", "oldest"] as const;

const SITE = "SparkFun's own online store (SparkFun Electronics)";
const MARKET = "One US store, prices in USD.";
const PRICES =
  "Prices are in USD as shown by SparkFun: price is the price the listing shows, regular_price the struck regular price it shows next to a special price (null when it shows none) and as_low_as the lowest quantity price it shows (As low as). Savings are never computed.";
const STOCK =
  "stock is SparkFun's stock label exactly as shown (In stock, Backorder, Low Stock, Out of stock, Discontinued); availability is the same label as a fixed value. SparkFun shows no stock count.";
const ITEM = "{id, sku, name, slug, url, image, price, regular_price, as_low_as, stock, availability}";
const LISTING =
  "sort, filters, page, pages, per_page, total, count, items [" + ITEM + "], facets [{id, name, values [{id, name, count, selected}]}], sorts";
const TIME = "Usually 2 to 10 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with SparkFun Electronics.";

const page = z.number().int().min(1).max(200).optional()
  .describe("Page number, 1 (default) to 200. pages in the answer is the page count at this per_page; a page past the last answers with no items and a note.");
const perPage = z.union([z.literal(12), z.literal(24), z.literal(36), z.literal(48)]).optional()
  .describe("Items a page: 12, 24 (default), 36 or 48, the sizes of SparkFun's own items-per-page menu.");
const filters = z.array(z.string().min(1).max(120)).max(8).optional()
  .describe("Up to 8 filter ids as facets[].values[].id of an earlier answer lists them, e.g. sf_global_qwiic_connector=8262 (has a Qwiic connector), sf_original_product=1 (SparkFun original) or sf_our_brands=5815 (a brand). Several values of one filter match any of them; values of different filters narrow the results the way SparkFun's own filter panel does.");

export function registerSparkfunTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/sparkfun/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_sparkfun",
    `One page of ${SITE} search for the words typed: development boards, sensors, GNSS / RTK, kits and parts, by name, SKU or part words (e.g. arduino, temperature sensor, zed-f9p, qwiic oled, DEV-11021). In SparkFun's relevance order or by name, price or release date (newest / oldest), narrowed by its own filters (form factor, Qwiic connector, brand, SparkFun original and more), with SparkFun's total and page count and every filter with its value counts. ${MARKET} Returns store, country, currency, query, no_match, ${LISTING}, notes. Words SparkFun matches nothing for answer no_match true with no items (charged). Send items[].slug to get_sparkfun_product for the quantity price breaks, features, specs and documents. ${PRICES} ${STOCK} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search words, as typed in SparkFun's own store search, e.g. arduino, temperature sensor, zed-f9p, qwiic oled or a SKU such as DEV-11021."),
      page,
      per_page: perPage,
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default), name_asc, name_desc, price_asc, price_desc, newest or oldest (by release date): the sorts of SparkFun's own sort menu."),
      filters,
    },
    post("search"),
  );

  server.tool(
    "get_sparkfun_category",
    `One page of a category of ${SITE} (e.g. gnss, development-boards/microcontrollers/arduino, sensors/environmental-sensors/temperature) by its path or link, with the same page sizes and filters as search_sparkfun, in SparkFun's own category order or by name, price or release date, with SparkFun's total and page count, every filter with its value counts, the category path and its subcategories with their counts. Same item fields as search_sparkfun. ${MARKET} Returns store, country, currency, category, name, url, ${LISTING}, breadcrumb [{name, path}], subcategories [{name, path, count}], notes. Send a subcategories[].path as category for a narrower category; send items[].slug to get_sparkfun_product for the full product. An unknown category is a charged 404. ${PRICES} ${STOCK} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(400)
        .describe("A category path as subcategories[].path or breadcrumb[].path gives it, e.g. gnss, development-boards/microcontrollers/arduino or sensors/environmental-sensors/temperature, or a SparkFun category link such as https://www.sparkfun.com/gnss.html."),
      page,
      per_page: perPage,
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("position (default, SparkFun's own category order), name_asc, name_desc, price_asc, price_desc, newest or oldest (by release date): the sorts of SparkFun's own sort menu."),
      filters,
    },
    post("category"),
  );

  server.tool(
    "get_sparkfun_product",
    `One product page of ${SITE} by its link or slug: product id, SKU, name, a short overview, price, the struck regular price next to a special price, the quantity price breaks of its Stock/Discounts box (e.g. 10+, 25+, 100+ unit prices as shown), the order step, the stock label, retired status and the notices the page shows, the category path, the Features & Specs list, documentation links (schematics, datasheets, hookup guides, libraries), images and videos. ${MARKET} Returns store, country, currency, id, sku, name, slug, url, summary, price, regular_price, quantity_breaks [{min_quantity, price}], quantity_increment, stock, availability, retired, notices, breadcrumb [{name, path}], features, documents [{name, url}], images, videos, notes. Prices are as shown by SparkFun on the product page; a retired product shows none and every price field is null. Savings are never computed. ${STOCK} Review texts are not returned. An unknown product is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      slug: z.string().min(1).max(300).optional()
        .describe("A SparkFun product page name as items[].slug gives it (the link without https://www.sparkfun.com/ and .html), e.g. arduino-uno-r3. Send slug or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A SparkFun product link as items[].url gives it, e.g. https://www.sparkfun.com/sparkfun-rtk-facet.html."),
    },
    post("product"),
  );
}
