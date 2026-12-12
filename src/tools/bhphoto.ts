import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/bhphoto.ts: B&H Photo (bhphotovideo.com), US store only, USD. 2 credits on every tool.
// filters takes ONE filter per search in total: one facet id with one value (a second pair is refused with a 400; zod
// checks the pair count here too). Rules the backend enforces and zod here does not: facet ids start fct_, the price
// band is not a filter; product takes exactly one of id or url, the url must be a new-item product page of the site. A
// number the site does not know is a charged 404; a refused request from the site is an uncharged 502. Usually 4 to
// 12 s, allow 90 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "best_sellers", "price_asc", "price_desc", "top_rated", "most_rated", "brand_asc", "brand_desc", "newest"] as const;

const SITE = "B&H Photo (bhphotovideo.com: cameras, lenses, audio, lighting, computers and pro video gear)";
const MARKET = "Store: United States only, prices in USD.";
const PRICES =
  "Prices are in USD as shown by B&H Photo: price is the price it shows now, regular_price the higher price it shows struck through beside it, and savings its own savings labels with the amounts it prints (e.g. Holiday Savings). Savings are never computed. When the site does not show a price (price_shown false, e.g. on discontinued items) every price field is null; map_message and call_for_price are the site's own price notices.";
const STOCK =
  'stock_status and stock_message are both the site\'s own, returned apart: B&H Photo shows "In Stock" for the status IN_STOCK (its stock_message is then not shown to the shopper) and shows stock_message for every other status (e.g. Special Order, Discontinued). The site shows no unit counts.';
const OPTIONS =
  "used, open_box and refurbished are the site's own lowest-priced offer of each kind for the item, with its condition grade as shown.";
const REFUSED = "When the site refuses a request, the answer is an uncharged 502: try again later.";
const TIME = "Usually 4 to 12 s; allow 90 s.";
const CREDITS = "2 credits per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with B&H Photo.";

const country = z.enum(["us"]).optional()
  .describe("us (default): the US store, the only one offered. Prices are in USD.");
const filterValue = z.union([z.string().min(1).max(100), z.number()]);

export function registerBhphotoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/bhphoto/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_bhphoto",
    `What ${SITE} finds for the words typed: 28 items a page in the site's order for the sort, with the site's total and page count, the price as shown, the struck-through regular price and the site's savings labels, stock status, the site's stock message and the text its results page prints beside the item (returned apart, never combined), rating and review count, the lowest used, open-box and refurbished offer, mail-in rebates, badge and key features; the site's filters with counts (category, brand, savings and stock incl. in stock only, rating and the category's own specs) and its nine sorts. ${MARKET} Returns store, country, currency, query, sort, filters, unmatched_filters, page, page_size, total, pages, count, has_more, items [{id, item_code, mfr_part, name, url, image, price, regular_price, savings [{type, label, amount, ends}], map_message, call_for_price, price_shown, stock_status, stock_message, stock_text, rating, review_count, badge, key_features, used, open_box, refurbished, rebates [{description, type, expires, redeemable_online}], shipping_type, store_pickup, flags}], facets [{id, name, options [{value, name, count, selected}]}], price_range, sorts, related_searches, used_count, notes. ONE filter (one facet id, one value) applies per search; a filter the site did not apply comes back in unmatched_filters. price_range is the price span of the results, for information (no price filter). Send items[].id to get_bhphoto_product. ${PRICES} ${STOCK} ${OPTIONS} ${REFUSED} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(200)
        .describe("Words typed into the site's search box, e.g. sony a7 iv or sd card."),
      country,
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, the site's Best Match order), best_sellers, price_asc, price_desc, top_rated, most_rated, brand_asc, brand_desc or newest."),
      filters: z.record(z.string(), filterValue)
        .refine((f) => Object.keys(f).length <= 1, { message: "B&H Photo applies ONE filter per search: send one {facet id: value} pair." })
        .optional()
        .describe('ONE filter per search in total, one {facet id: value} pair: facets[].id and facets[].options[].value of an answer, e.g. {"fct_a_filter_by": "03_INSTOCK"} for in-stock items or {"fct_brand_name": "sandisk"}. A second pair or a list of values is refused (400, not charged); there is no price filter.'),
      page: z.number().int().min(1).max(100).optional()
        .describe("The page of results, 1 to 100, 28 items a page (default 1)."),
    },
    post("search"),
  );

  server.tool(
    "get_bhphoto_product",
    `One product of ${SITE} by its B&H number or page link: the price as shown, the struck-through regular price and savings labels, stock status and the site's stock message, the site's delivery estimate with the place it assumed (that place can change between requests), pickup status at its New York City SuperStore with that store's published address, the lowest used, open-box and refurbished offer, every configuration and kit option with its own price and stock, rating and review count (no review text), key features, what is in the box, full specifications with UPC, mail-in rebates, the protection plans offered with their prices and the per-order limit. ${MARKET} Returns store, country, currency, requested, product {id, item_code, mfr_part, upc, name, brand, authorized_dealer, url, image, price, regular_price, savings, map_message, call_for_price, price_shown, stock_status, stock_message, delivery {estimated_day, order_by, estimated_for, shipping_type}, store_pickup {status, on_display, store_purchase, store}, buying_options {used, open_box, refurbished}, configurations [{name, options [{name, selected, disabled, id, item_code, price, regular_price, stock_status, stock_message, url}]}], rating, review_count, badge, key_features, in_the_box, specifications [{item, upc, groups [{name, key_specs, specs [{name, value}]}]}], rebates, warranty {manufacturer, protection_plans [{name, plan, years, price, regular_price, item_code}]}, max_per_order, cannot_ship_to, flags}, notes. configurations[].options[].id works as id here. A number the site does not know is a charged 404. ${PRICES} ${STOCK} ${OPTIONS} ${REFUSED} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.union([z.string().min(3).max(16), z.number().int()]).optional()
        .describe("B&H Photo's product number: items[].id of search_bhphoto (the number in a product link before -REG), e.g. 1667800. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product page link, e.g. https://www.bhphotovideo.com/c/product/1667800-REG/sony_ilce_7m4_b_alpha_a7_iv_mirrorless.html (new items; used and open-box offers come under buying_options)."),
      country,
    },
    post("product"),
  );
}
