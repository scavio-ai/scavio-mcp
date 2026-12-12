import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/playstationdirect.ts: PlayStation Direct (direct.playstation.com, Sony's own US store),
// US store only, USD. 1 credit on every tool. Rules the backend enforces and zod here does not: product takes exactly one
// of id, ids or url; codes are 5 to 12 digits; a link must be a product page of the store; filters keys are the facet ids,
// up to 10 values each and 20 in all, category a code such as SIECategory112, badge the store's badge. Codes the store does
// not know are listed in not_found; when none is known the answer is a charged 404. A waiting-room answer is an uncharged
// 503 with Retry-After 300. Usually 2 to 15 s, allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field
// on every call.

const SORTS = ["newest", "name_asc", "name_desc", "price_asc", "price_desc"] as const;
const FACETS = "playable_device, featured_games, genre, age_rating, category, badge";

const SITE = "PlayStation Direct (direct.playstation.com, Sony's own US store)";
const MARKET = "Store: United States only, prices in USD.";
const PRICES =
  "Prices are in USD as shown by PlayStation Direct: price is what it asks now and, while the store runs a promotion on an item, list_price is the regular price it shows beside it, with promotion_start and promotion_end the promotion's own dates (UTC); price_text and list_price_text are the store's own text. Savings are never computed.";
const STOCK =
  "stock_status is the store's own status (inStock, outOfStock, comingSoon) with its low_stock flag; the store shows no unit counts. sign_in_required true means the store sells the item to signed-in shoppers only; ps_plus_required true means it is offered to PlayStation Plus members only. badge is the store's own badge (DEAL, EXCLUSIVE, COMING_SOON); a DEAL badge does not always come with a lower price.";
const QUEUE =
  "When the store holds visitors in its waiting room (its queue on busy release days), the answer is an uncharged 503 with Retry-After 300: try again later.";
const TIME = "Usually 2 to 15 s; allow 60 s.";
const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";

const country = z.enum(["us"]).optional()
  .describe("us (default): the US store, the only one offered. Prices are in USD.");
const code = z.union([z.string().min(5).max(12), z.number().int()]);
const filterValue = z.union([z.string().min(1).max(100), z.number()]);

export function registerPlaystationDirectTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/playstationdirect/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_playstationdirect",
    `What ${SITE} finds for the words typed, or the whole store when no words are sent: PS5 consoles, controllers, headsets, accessories, games, Certified Refurbished hardware and merchandise. Up to 100 items a page (default 24) in the store's order for the sort, with the store's total and page count, the price as shown, the regular price and the promotion's dates during a promotion, stock status with the low-stock flag, pre-order, release date, sign-in-to-buy and PlayStation Plus flags and the store's badge; the store's filters with counts (playable device, featured games, genre, age rating), plus category and badge filters, and its five sorts. ${MARKET} Returns store, country, currency, query, sort, filters, unmatched_filters, page, page_size, total, pages, count, has_more, items [{id, name, url, image, price, list_price, price_text, list_price_text, promotion_start, promotion_end, stock_status, low_stock, pre_order, release_date, sign_in_required, ps_plus_required, badge, base_product}], facets [{id, name, multi_select, options [{value, name, count, selected}]}], sorts, keyword_page, notes. Filter values the store did not apply come back in unmatched_filters. Send items[].id to get_playstationdirect_product (up to 100 codes in one call). ${PRICES} ${STOCK} ${QUEUE} ${TIME} ${CREDITS}`,
    {
      query: z.string().max(100).optional()
        .describe("Words typed into the store's search box, e.g. dualsense or ps5 console. Leave it out to list the whole store."),
      country,
      sort: z.enum(SORTS).optional()
        .describe("newest (default, the store's own Most Recent order), name_asc, name_desc, price_asc or price_desc."),
      filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
        .describe(`The store's own filters, one value or a list per facet (up to 10 each, 20 in all): {facet id: value}, e.g. {"genre": ["Action", "Adventure"]}, {"badge": "DEAL"} or {"category": "SIECategory112"}. Facet ids: ${FACETS}. Values are facets[].options[].value of an answer; category takes a category code (category_path[].code of get_playstationdirect_product, e.g. SIECategory112 for PS5 Accessories) and badge the store's badge (DEAL, EXCLUSIVE, COMING_SOON; badge DEAL lists the items the store marks as deals, not all of them carry a lower price).`),
      page: z.number().int().min(1).max(50).optional()
        .describe("The page of results, 1 to 50 (default 1)."),
      page_size: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1 to 100 (default 24)."),
    },
    post("search"),
  );

  server.tool(
    "get_playstationdirect_product",
    `One or up to 100 products of ${SITE} in one call by product code, or one by its page link: the price as shown, the regular price and the promotion's dates during a promotion, stock status and low-stock flag, purchasable, pre-order, release date with the store's own wording, the store's per-order limit (max_order_quantity, null when it sets no number), sign-in-to-buy and PlayStation Plus flags, the store's badge, the category path (its codes work as the category filter of search_playstationdirect) and the store's compatibility notices. ${MARKET} Returns store, country, currency, requested, url, count, products [{id, name, overline, base_product, price, list_price, price_text, list_price_text, promotion_start, promotion_end, stock_status, low_stock, purchasable, pre_order, release_date, release_date_text, max_order_quantity, sign_in_required, ps_plus_required, badge, primary_category, category_path [{code, name}], compatibility_notices [{text, bold}]}], not_found, notes. Codes the store does not know are listed in not_found; when none is known the answer is a charged 404. ${PRICES} ${STOCK} ${QUEUE} ${TIME} ${CREDITS}`,
    {
      id: code.optional()
        .describe("The store's product code: items[].id of search_playstationdirect, e.g. 1000039935. Send one of id, ids or url."),
      ids: z.union([z.array(code).min(1).max(100), z.string().min(5).max(1400)]).optional()
        .describe('Up to 100 product codes in one call for 1 credit: a list, e.g. ["1000039935", "1000035016"], or one string with commas.'),
      url: z.string().min(20).max(1000).optional()
        .describe("Or one product page link, e.g. https://direct.playstation.com/en-us/buy-accessories/dualsense-wireless-controller."),
      country,
    },
    post("product"),
  );
}
