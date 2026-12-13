import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/canon.ts: the Canon USA Store, Canon U.S.A.'s own online store (cameras, lenses,
// printers, ink and paper, scanners, refurbished), www.usa.canon.com, USD only. Two tools, 1 credit each; no keyword
// search. category: per_page 12, 24 (default) or 36 (CN_PAGE_SIZES), page 1 to 100 (CN_MAX_PAGE), sorts CN_SORTS
// (recommended = default), up to 8 filter ids (CN_MAX_FILTERS) from facets[].values[].id, in_stock_only. Rules the
// backend enforces and zod here does not: sort aliases; filter ids are current_deals=<n>, facet_<key>=<n> or one
// price=<from>-<to>; at most 2 different facet_cameras / facet_lens / facet_printer filters in one request; a category
// link carries its own page, per_page, sort and filters, and any of them sent both in the link and as a field is a 400;
// product takes one of url, slug or product_id (product_id with url or slug is a 400; url wins over slug). country is
// us only, so it is left out here. An unknown category, a page past the last or an unknown product is a charged 404.
// One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "price_asc", "price_desc", "rating"] as const;

const SITE = "the Canon USA Store, Canon U.S.A.'s own online store (cameras, lenses, printers, ink and paper, scanners and refurbished items)";
const MARKET = "The Canon USA Store (www.usa.canon.com), prices in USD; no other country.";
const PRICES =
  "Prices are in USD as shown on the Canon USA Store, before tax and shipping: price is the price shown with its own label (price_label, e.g. Special Price, or As low as for items with options, where it is the lowest option price) and regular_price the struck regular price where the store shows one, else null. Offers are the store's own offer lines as written. Savings are never computed.";
const STOCK =
  "in_stock and stock_label are the store's own stock flag and label; sellable is false for items the store lists without an online price (no price is returned for them).";
const ITEM = "{product_id, item_code, name, slug, url, price, regular_price, price_label, sellable, in_stock, stock_label, offers}";
const VARIANT =
  "{variant_id, item_code, name, upc, options, price, regular_price, tier_prices [{min_quantity, price}], in_stock, stock_label, units_in_stock, discontinued, free_shipping, max_order_quantity, offers}";
const TIME = "Usually 5 to 60 s; allow 180 s.";
const SLOW = "Allow a client timeout of at least 180 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Canon.";

export function registerCanonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/canon/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_canon_category",
    `One page of a category of ${SITE} by its path or link, such as digital-cameras/mirrorless-cameras, camera-lenses/mirrorless-lenses, printers/megatank-printers, ink-toner/ink, printer-paper/photo-paper, office/scanners, digital-cameras/refurbished-cameras or deals/lens-deals. 12, 24 or 36 products a page in the store's recommended order or by price or rating, narrowed by the store's own filters (current deals such as On Sale or Free Shipping, product attributes, a price range) and to items the store shows as in stock, with the store's total, page count, the count of items in stock and every filter with its values and counts. Each product with its product id, item code, name, link, price with its label, struck regular price, whether it is sold online, stock flag and label, and the store's offer lines (e.g. $200 Instant Savings, FREE Standard Shipping). There is no keyword search: start from a category. ${MARKET} Returns store, country, currency, site, category, name, url, page, pages, per_page, total, count, has_next_page, sort, applied_filters, in_stock_only, items [${ITEM}], facets [{id, name, multi_select, values [{id, name, count, selected}]}], in_stock_count, breadcrumb [{name, url}], notes. A category with no products (or none for the filters) answers total 0 with no items. Send items[].slug or items[].product_id to get_canon_product for the rating, review count, offer terms, every option with its UPC, stock quantity and per-order limit, specs and box contents. An unknown category, or a page past the last, is a charged 404. ${PRICES} ${STOCK} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(800)
        .describe("A category path as the store's links name it, e.g. digital-cameras/mirrorless-cameras, camera-lenses/mirrorless-lenses, printers/megatank-printers, ink-toner/ink, printer-paper/photo-paper, office/scanners, digital-cameras/refurbished-cameras, deals/lens-deals or printers; or a Canon USA Store category link such as https://www.usa.canon.com/shop/printers/megatank-printers (its page, page size, sort and filters are read from the link)."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page number, 1 (default) to 100. pages in the answer is the page count at this per_page."),
      per_page: z.union([z.literal(12), z.literal(24), z.literal(36)]).optional()
        .describe("Products a page: 12, 24 (default) or 36."),
      sort: z.enum(SORTS).optional()
        .describe("recommended (default, the store's own order), price_asc, price_desc or rating."),
      filters: z.array(z.string().min(1).max(120)).max(8).optional()
        .describe("Up to 8 filter ids as facets[].values[].id of an earlier answer gives them, e.g. current_deals=1000 (On Sale), facet_cameras_configuration=1122 (Body), facet_ink_color=924 or one price range such as price=500-1000. Several ids of one filter match any of them. At most 2 different camera, lens or printer attribute filters in one request. Not with a category link that already carries filters."),
      in_stock_only: z.boolean().optional()
        .describe("true to list only the items the store shows as in stock."),
    },
    post("category"),
  );

  server.tool(
    "get_canon_product",
    `One product of ${SITE} by its link, slug or product id: SKU, item code, name, whether it has options, price with its label, struck regular price, whether it is sold online, stock flag and label, rating and review count (the store's own review summary), the store's offer blocks with their terms as written (validity dates and limits), every option of the item (options as the store names them, e.g. merchandise_type New or Refurbished, color) with its item code, UPC, price, struck regular price, tier prices, stock flag and label, units in stock (the store's own stock quantity where it shows the option in stock, else null), discontinued and free-shipping flags, per-order quantity limit and the offers that apply to it; plus the overview, the spec table by group, box contents and the category path. An item without options has one variant: the item itself. ${MARKET} Returns store, country, currency, site, product_id, sku, item_code, name, slug, url, has_options, price, regular_price, price_label, sellable, in_stock, stock_label, rating, review_count, offers [{name, terms}], variants [${VARIANT}], overview, specs [{group, name, value}], in_the_box, breadcrumb [{name, url}], notes. ${PRICES} ${STOCK} Review texts and images are not returned. An unknown product is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Canon USA Store product link as items[].url gives it, e.g. https://www.usa.canon.com/shop/p/eos-r6-mark-iii. Send one of url, slug or product_id."),
      slug: z.string().min(1).max(300).optional()
        .describe("A product as items[].slug gives it (the name in its link), e.g. eos-r6-mark-iii or megatank-gx7120. Send one of url, slug or product_id."),
      product_id: z.number().int().min(1).optional()
        .describe("The store's product id as items[].product_id gives it, e.g. 203033. Send one of url, slug or product_id."),
    },
    post("product"),
  );
}
