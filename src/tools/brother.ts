import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/brother.ts: the Brother USA Store, Brother International's own US online store
// (printers, ink and toner, label makers, sewing and crafting machines, refurbished), www.brother-usa.com, USD only.
// Two tools, 1 credit each; no keyword search. category: 15 products a page (BR_PAGE_SIZE, fixed), page 1 to 300
// (BR_MAX_PAGE), sorts BR_SORTS (recommended = default), up to 8 filter values in all (BR_MAX_FILTERS) from
// facets[].values[].id. Rules the backend enforces and zod here does not: sort aliases; a filter id is
// c_<attribute>=<value>, several values of one filter joined with | (each counts toward the 8); values holding a space
// cannot be applied (their id is null in facets) and are a 400; a category link carries its own page, sort and filters,
// and any of them sent both in the link and as a field is a 400; product takes url or product_id (both is a 400).
// country is us only, so it is left out here. An unknown category, a page past the last or an unknown product is a
// charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "price_asc", "price_desc"] as const;

const SITE =
  "the Brother USA Store, Brother International's own US online store (printers, ink and toner, label makers and label printers, scanners, sewing and embroidery machines, cutting and crafting, supplies, deals, certified refurbished and outlet items)";
const MARKET = "The Brother USA Store (www.brother-usa.com), prices in USD; no other country.";
const PRICES =
  "Prices are in USD as shown on the Brother USA Store, before tax and shipping: price is the promotional price where the store shows one, with the list price it replaces as regular_price (struck on the page), else the list price with regular_price null. tier_prices are the store's list-price tiers by quantity. Items the store lists without an online price have no price and sellable false. Offers are the store's promotion lines as written, store-wide lines included. Savings are never computed.";
const ITEM =
  "{product_id, name, url, condition, price, regular_price, sellable, orderable, tier_prices [{min_quantity, price}], offers, variants [{product_id, name, options, price, regular_price, sellable, orderable}]}";
const VARIANT = "{product_id, name, options, list_price, sellable, orderable}";
const TIME = "Usually 2 to 15 s; allow 60 s.";
const SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Brother.";

export function registerBrotherTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/brother/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_brother_category",
    `One page of a category of ${SITE} by its path or link, such as shop/printers/laser-printers, shop/printers/inkjet-printers, shop/ink-toner/toner, shop/ink-toner/ink, shop/label-makers-printers/office-home-label-makers, shop/sewing-embroidery/sewing, shop/cutting-crafting/cutting-machines, shop/deals/weekly-deals, shop/deals/refurbished or outlet. 15 products a page (fixed) in the store's recommended order or by price, narrowed by the store's own filters (condition New or Refurbished, series, print technology, connectivity, features and more), with the store's total, page count, every filter with its values and counts, the subcategories below the category and its breadcrumb. Each product with its product id, name, link, condition, price as shown, struck regular price, whether it is sold online, the store's orderable flag, tier prices, the store's promotion lines and its options (e.g. Condition New or Refurbished) with their own prices. There is no keyword search: start from a category. ${MARKET} Returns store, country, currency, site, category, category_id, name, url, page, pages, per_page, total, count, has_next_page, sort, applied_filters, items [${ITEM}], facets [{id, name, values [{id, name, value, count, selected}]}], subcategories [{name, category, url}], breadcrumb [{name, category, url}], notes. Filter values whose id is null are listed for information only. A category with no products (or none for the filters) answers total 0 with no items. Send items[].product_id or items[].url to get_brother_product for the stock units, order quantity rules, every option, highlights, specs and box contents. An unknown category, or a page past the last, is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(800)
        .describe("A category path as the store's links name it after /c/, e.g. shop/printers/laser-printers, shop/printers/inkjet-printers, shop/ink-toner/toner, shop/ink-toner/ink, shop/label-makers-printers/office-home-label-makers, shop/sewing-embroidery/sewing, shop/cutting-crafting/cutting-machines, shop/deals/weekly-deals, shop/deals/refurbished or outlet (subcategories[].category gives the paths below a category); or a Brother USA Store category link such as https://www.brother-usa.com/c/shop/printers/laser-printers (its page, sort and filters are read from the link)."),
      page: z.number().int().min(1).max(300).optional()
        .describe("Page number, 1 (default) to 300; 15 products a page. pages in the answer is the page count."),
      sort: z.enum(SORTS).optional()
        .describe("recommended (default, the store's own order), price_asc or price_desc."),
      filters: z.array(z.string().min(1).max(160)).max(8).optional()
        .describe("Filter ids as facets[].values[].id of an earlier answer gives them, e.g. c_productCondition=Refurbished or c_productSeries=Workgroup; several values of one filter as c_productSeries=Laser|Workgroup match any of them. Up to 8 filter values in all. Values whose id is null cannot be used as filters. Not with a category link that already carries filters."),
    },
    post("category"),
  );

  server.tool(
    "get_brother_product",
    `One product of ${SITE} by its link or product id: name, brand, condition, price as shown, struck regular price, whether it is sold online, the store's orderable, backorderable and preorderable flags, stock_level and available_to_sell (the store's own stock figures for the item, exact units as its data holds them; many items read 1000, the highest figure seen), minimum and step order quantity, tier prices, the store's promotion lines, the option attributes with their values, every option of the item (condition, or color and yield for supplies) with its product id, list price and orderable flag, bullet highlights, the spec table by group, box contents and launch date. Ask for an option's product_id for its own price as shown and its stock units. ${MARKET} Returns store, country, currency, site, product_id, name, brand, url, primary_category_id, condition, price, regular_price, sellable, orderable, backorderable, preorderable, stock_level, available_to_sell, min_order_quantity, step_quantity, tier_prices [{min_quantity, price}], offers, option_attributes [{id, name, values [{value, name, orderable}]}], variants [${VARIANT}], highlights, specs [{group, name, value}], in_the_box [{name, value}], launch_date, notes. ${PRICES} Supplies show no spec table or box contents. Ratings, review texts and images are not returned. An unknown product is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Brother USA Store product link as items[].url gives it, e.g. https://www.brother-usa.com/p/laser-printers/HLL2405W. Send url or product_id."),
      product_id: z.string().min(2).max(60).optional()
        .describe("The store's product id as items[].product_id or variants[].product_id gives it, e.g. HLL2405W, TN229BK or RMFCL2807DW (a refurbished option). Printer ids leave out the dash of the model name: HL-L2405W is HLL2405W. Send url or product_id."),
    },
    post("product"),
  );
}
