import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/stockx.ts: StockX (stockx.com, the resale marketplace for sneakers, apparel,
// collectibles, trading cards and electronics; US market only, US dollars). 2 credits per StockX page read: 2 on every
// tool; get_stockx_market 4 with url_key (or url) alone, 2 with style_id, +2 when the size ladder runs onto a second
// page. Rules the backend enforces and zod here does not: product takes url_key or url; market takes url_key / url, or
// style_id + size_type. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Lowest asks,
// highest bids, last sales and the sales statistics are returned as shown by StockX; Scavio computes none.

const SORTS = ["featured", "most_active", "lowest_ask", "release_date"] as const;
const SIZE_TYPES = ["men", "women", "youth", "apparel_men", "apparel_women", "apparel_youth"] as const;
const GENDERS = "men, women, unisex, kids";
const CONDITIONS = "new, new_other, used";

const BILL = "Billed on what the request read (credits_used): 2 credits per StockX page read. Failed calls and refused inputs are not charged; a not-found is charged.";
const TWO = `2 credits. ${BILL} Allow a client timeout of at least 180 s.`;
const STORE = "StockX (stockx.com, the resale marketplace for sneakers, apparel, collectibles, trading cards and electronics; US market only, US dollars). Scavio fetches the public StockX page on request.";
const MARKET =
  "market {lowest_ask, lowest_ask_updated_at, highest_bid, highest_bid_updated_at, last_sale, asks {standard, express_standard, express_expedited, express_next_day: {count, lowest_ask, lowest_ask_with_processing_fee, lowest_ask_with_processing_fee_rounded}}, annual {average_price, volatility, sales_count, price_premium}, last_90_days {average_price, sales_count}, last_72_hours {sales_count}} (US dollars, as shown by StockX; null where StockX shows none)";
const ROW = `position, is_ad (a promoted tile StockX mixes in), url_key (the input of get_stockx_product and get_stockx_market), url, product_id, title, name, model, brand, gender, condition, product_category, primary_category, categories, listing_type, release_date (as listed; some are placeholders far ahead), image, thumbnail, variant_count, variant_id and size / size_conversions (rows of one size: sizes filter or promoted tiles), ${MARKET}`;
const LIST = `total (StockX caps it at 1,000), total_capped, page, page_size (40), page_count, count, has_more, sort, items [{${ROW}}], facets {categories [{slug, name, count, level, parent}], brands, genders, conditions, colors, sizes {<size_type>: [{label, count}]}, price_range, switches}, notes. Product rows carry product-level numbers taken across all sizes, so a highest bid can be above the lowest ask; per-size numbers come from get_stockx_market`;

const list = (description: string) =>
  z.union([z.string().min(1).max(400), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional().describe(description);
const sort = () =>
  z.enum(SORTS).optional()
    .describe("featured (default), most_active, lowest_ask or release_date (newest release date first, as StockX orders it).");
const page = () =>
  z.number().int().min(1).max(25).optional()
    .describe("Page (1-25), 40 results per page; StockX lists up to 1,000 results per listing.");
const sizeType = (description: string) => z.enum(SIZE_TYPES).optional().describe(description);
const sizes = (description: string) =>
  z.union([z.string().min(1).max(600), z.array(z.union([z.string().min(1).max(20), z.number()])).min(1).max(41)]).optional().describe(description);

const filterFields = {
  category: z.string().min(1).max(81).optional()
    .describe("A StockX category slug (get_stockx_filters categories[].slug, e.g. sneakers, t-shirts, trading-cards)."),
  brand: list("One or more StockX brand slugs (get_stockx_filters brands[].slug, e.g. nike, adidas; array or comma-separated)."),
  gender: list(`One or more of ${GENDERS}.`),
  condition: list(`One or more of ${CONDITIONS} (StockX's own condition labels are in get_stockx_filters conditions).`),
  color: list("One or more StockX color values (get_stockx_filters colors[].value, e.g. black, white, multi)."),
  below_retail: z.boolean().optional()
    .describe("true: only items whose lowest ask StockX shows below retail."),
  available_now: z.boolean().optional()
    .describe("true: StockX's Available Now filter."),
  xpress_ship: z.boolean().optional()
    .describe("true: StockX's Xpress Ship filter."),
  price_min: z.number().int().min(0).max(100000).optional()
    .describe("Lowest ask from, in US dollars."),
  price_max: z.number().int().min(0).max(100000).optional()
    .describe("Lowest ask up to, in US dollars."),
  size_type: sizeType("men, women, youth (kids' C / Y sizes), apparel_men, apparel_women or apparel_youth. Needed with sizes."),
  sizes: sizes("With size_type: only these sizes, as StockX labels them (US M 10, US W 8, 10.5C, 4Y, M) or bare numbers for men / women (10 -> US M 10); results become one row per size (variant_id, size) with that size's numbers. The labels are in get_stockx_filters sizes."),
};
const { category: _category, ...filtersNoCategory } = filterFields;
const { brand: _brand, ...filtersNoBrand } = filterFields;
const FILTERS = "Filters: category, brand, gender, condition (new, new_other, used), color, below_retail, available_now, xpress_ship, price_min / price_max (lowest ask, USD), size_type + sizes";

const urlKey = (description: string) => z.string().min(2).max(300).optional().describe(description);
const url = () => z.string().min(10).max(400).optional().describe("A stockx.com product link, instead of url_key.");

export function registerStockxTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/stockx/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_stockx",
    `Search ${STORE} StockX's developer API needs an approved seller account and API key. By keywords or a style id, with sort (featured, most_active, lowest_ask, release_date) and page. ${FILTERS}. Returns country, currency, query, sort, filters, ${LIST}. No match is an empty list. ${TWO}`,
    {
      query: z.string().min(1).max(200)
        .describe("Keywords or a style id, as typed in the StockX search box. Example: jordan 4."),
      sort: sort(),
      page: page(),
      ...filterFields,
    },
    post("search"),
  );

  server.tool(
    "get_stockx_product",
    `One StockX product's catalogue by url_key or stockx.com link (US market): country, currency, url_key, url, product_id, title, primary_title, secondary_title, brand, brand_slug, model, style_id, colorway, retail_price (USD, as listed), release_date and restock_date (as listed; some release dates are placeholders far in the future), traits [{name, value}], description (short plain text), product_category, primary_category, categories [{slug, name, level}], gender, condition, conditions [{value, name}], tags, listing_type, size_types, default_size_conversion, size_conversions_available, size_count, sizes [{variant_id, size, size_base, size_type, size_conversions, upc, itf14, gtins}], images {image, small, thumbnail, gallery, images_360}, breadcrumbs, return_eligible, resell_no_fee, notes. Catalogue only: lowest ask, highest bid and last sale per size come from get_stockx_market. An unknown url key is a charged 404. ${TWO}`,
    {
      url_key: urlKey("A StockX product url key (search_stockx items[].url_key). Example: nike-dunk-low-retro-white-black-2021."),
      url: url(),
    },
    post("product"),
  );

  server.tool(
    "get_stockx_market",
    `Per-size market numbers of one StockX product for one size type (men, women, youth or apparel), US market, as shown by StockX: country, currency, url_key, url, style_id, title, brand, size_type, matched_by, one_size, sizes_requested, count, sizes [{size (StockX's label, e.g. US M 10), size_base, size_conversions, variant_id, lowest_ask, lowest_ask_updated_at, highest_bid, highest_bid_updated_at, last_sale, asks {standard, express_standard, express_expedited, express_next_day: {count, lowest_ask, lowest_ask_with_processing_fee, lowest_ask_with_processing_fee_rounded}}, annual {average_price, volatility, sales_count, price_premium (a fraction over retail)}, last_90_days {average_price, sales_count}, last_72_hours {sales_count}}] (US dollars; null where StockX shows none), not_listed, pages_read, complete, notes. Send url_key (or url): the product page is read first for its style id and sizes, 4 credits. Or style_id + size_type: 2 credits, the product StockX ranks first for the style id. Or both: 2 credits, url_key says which product. A size ladder that runs past StockX's first page of 40 rows reads a second page (+2 credits). Unknown sizes are refused (400) with the size type's labels. Sales history lists and price charts are not available. ${BILL} Allow a client timeout of at least 180 s.`,
    {
      url_key: urlKey("A StockX product url key (search_stockx items[].url_key). Example: air-jordan-4-retro-og-bred-2026."),
      url: url(),
      style_id: z.string().min(2).max(40).optional()
        .describe("The product's style id (get_stockx_product style_id). Needs size_type. With url_key too, url_key says which product (2 credits instead of 4). Example: IX8180-001."),
      size_type: sizeType("men, women, youth, apparel_men, apparel_women or apparel_youth. Required with style_id; with url_key alone it comes from the product."),
      sizes: sizes("Only these sizes (StockX labels such as US M 10, or bare numbers for men / women). Default: every size of the product for the size type."),
    },
    post("market"),
  );

  server.tool(
    "get_stockx_category",
    `One StockX category's listing by slug (e.g. sneakers, apparel, t-shirts, trading-cards), US market, 40 per page, with sort and filters (brand, gender, condition, color, below_retail, available_now, xpress_ship, price range, sizes). Returns country, currency, category, category_name, sort, filters, ${LIST}. An unknown slug is a charged 404. ${TWO}`,
    {
      category: z.string().min(1).max(200)
        .describe("A StockX category slug (get_stockx_filters categories[].slug, e.g. sneakers, apparel, t-shirts) or a stockx.com/category link."),
      sort: sort(),
      page: page(),
      ...filtersNoCategory,
    },
    post("category"),
  );

  server.tool(
    "get_stockx_brand",
    `One brand's StockX listing by slug (e.g. nike, adidas, new-balance), US market, 40 per page, with sort and filters (category, gender, condition, color, below_retail, available_now, xpress_ship, price range, sizes). Returns country, currency, brand, brand_name, sort, filters, ${LIST}. An unknown slug is a charged 404. ${TWO}`,
    {
      brand: z.string().min(1).max(200)
        .describe("A StockX brand slug (get_stockx_filters brands[].slug, e.g. nike, new-balance) or a stockx.com/brands link."),
      sort: sort(),
      page: page(),
      ...filtersNoBrand,
    },
    post("brand"),
  );

  server.tool(
    "get_stockx_filters",
    `The filters StockX offers, with its counts, for the whole catalogue or one category (US market): country, currency, category, total, total_capped, categories [{slug, name, count, level, parent}] (the category tree), brands [{slug, name, count}] (StockX's top brands for the scope), genders, conditions, colors, sizes {men, women, youth, apparel_men, apparel_women, apparel_youth: [{label, count}]} (the size labels get_stockx_market takes), price_range, switches, sorts, size_types, notes. The slugs and values are the filter values of the other StockX tools. ${TWO}`,
    {
      category: z.string().min(1).max(200).optional()
        .describe("A category slug: its filters and counts. Without it: the whole catalogue. Example: sneakers."),
    },
    post("filters"),
  );
}
