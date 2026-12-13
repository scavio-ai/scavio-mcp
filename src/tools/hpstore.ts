import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/hpstore.ts: the HP Store, HP's own US online store (laptops, desktops, printers, ink
// and toner, monitors and accessories), www.hp.com/us-en/shop, USD only; no country or language field. Two tools,
// 1 credit each; no keyword search. category: 48 products a page (HS_PAGE_SIZE), page 1 to 100 (HS_MAX_PAGE), sorts
// HS_SORTS (no sort = the category's own default order), up to 8 filter ids (HS_MAX_FILTERS) from facets[].values[].id.
// Rules the backend enforces and zod here does not: sort aliases (relevance, best_sellers, price_low_to_high, ...);
// category aliases (accessories, ink, gaming; monitors = accessories with subcat=Monitors); a category link carries its
// own filters, sort and page, and filters sent both in the link and as filters is a 400; filter ids are key=value with
// the store's own letters and digits; product takes url or slug (url wins), the url an HP Store /pdp/ link. An unknown
// category, a page past the last or an unknown product is a charged 404. One backend time constant: TIME. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "best_selling", "price_asc", "price_desc", "newest", "rating", "best_deals", "name"] as const;

const SITE = "the HP Store, HP's own online store (laptops, desktops, printers, ink and toner, monitors and accessories)";
const MARKET = "The HP Store in the United States (www.hp.com/us-en/shop), prices in USD; no other country.";
const PRICES =
  "Prices are as shown on the HP Store, before tax: price is the price shown, regular_price the struck price shown next to it (null when none is shown) and promo_message the store's own instant-savings line. Savings are never computed. These are the public prices shown to any visitor: member, employee and rewards prices are never returned.";
const STOCK =
  "in_stock, stock_message (e.g. In Stock, Limited Stock, Hurry, last few remaining), low_stock, coming_soon, backorder and available_date are the store's own stock line, flags and dates; units_left is the store's own figure where it gives one (some low-stock items), else null.";
const ITEM =
  "{sku, name, item_id, slug, url, brand, price, regular_price, promo_message, in_stock, stock_message, low_stock, units_left, coming_soon, backorder, available_date, product_type, badges, rating, review_count, upc, gtin, category, series, form_factor, operating_system, highlights, offers, ship_date, delivery_estimate, is_new}";
const TIME = "Usually 5 to 45 s; allow 180 s.";
const SLOW = "Allow a client timeout of at least 180 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with HP.";

export function registerHpstoreTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/hpstore/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_hpstore_category",
    `One page of a category of ${SITE} by its name or link: laptops, desktops, printers, ink (ink, toner and paper), accessories, monitors, business-solutions, gaming, or a narrower one such as 17-inch-laptops or printers-on-sale. 48 products a page in the category's own default order or by recommended, best selling, price, newest, rating, best deals or name, narrowed by the store's own filters (use, processor, memory, screen size, sale, availability and more), with the store's total, page count and every filter with its values and counts. Each product with its SKU, name, link, price, struck price, instant-savings line, stock line, rating, review count, UPC, GTIN, series, key points, the titles of the store's offers, ship date, delivery estimate and product_type (ready_to_ship, customizable = built to order, bundle, or third_party = another brand the store sells). There is no keyword search: start from a category. ${MARKET} Returns store, country, currency, site, category, name, url, sort, filters, page, pages, per_page, total, count, has_next_page, items [${ITEM}], facets [{id, name, values [{id, name, count, selected}]}], sorts, notes. sorts lists the sorts of this category's own menu; a category with no products for these filters answers total 0 with no items. Send items[].slug to get_hpstore_product for the product's warranty, model, ship message, country of origin, offer texts and category path. An unknown category, or a page past the last, is a charged 404. ${PRICES} ${STOCK} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(600)
        .describe("A category as the store's category links name it: laptops, desktops, printers, monitors (the accessories category with the Monitors filter), accessories, ink (ink, toner and paper), business-solutions, gaming, or a narrower one such as 17-inch-laptops or printers-on-sale; or an HP Store category link such as https://www.hp.com/us-en/shop/vwa/laptops/segm=Home (its filters, sort and page are read from the link)."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page number, 1 (default) to 100; 48 products a page."),
      sort: z.enum(SORTS).optional()
        .describe("recommended, best_selling, price_asc, price_desc, newest, rating, best_deals or name: the sorts of the store's own sort menu (each category shows some of them; sorts in the answer lists them). Leave it out for the category's own default order (recommended for laptops, desktops and printers, best selling for accessories and ink)."),
      filters: z.array(z.string().min(1).max(220)).max(8).optional()
        .describe("Up to 8 filter ids as facets[].values[].id of an earlier answer gives them, e.g. segm=Home, proc=Intel-Core-i7, scrs=17-, Deal=Sale, availability=In-Stock or subcat=Monitors (in accessories). Several values of one filter match any of them; different filters must all match. Not with a category link that already carries filters."),
    },
    post("category"),
  );

  server.tool(
    "get_hpstore_product",
    `One product page of ${SITE} by its link or slug: SKU, item id, name, brand, price, the struck price, the store's instant-savings line, the stock line and flags (with units left where the store gives a figure), product_type (ready_to_ship, customizable = built to order, bundle or third_party), badges, rating and review count, UPC, GTIN, category, series, model, form factor, operating system, key points, the store's offers (title and text), ship date and message, delivery estimate, warranty line, country of origin and the store's category path. ${MARKET} Returns store, country, currency, site, sku, name, item_id, slug, url, brand, price, regular_price, promo_message, in_stock, stock_message, low_stock, units_left, coming_soon, backorder, available_date, product_type, badges, rating, review_count, upc, gtin, category, series, model, form_factor, operating_system, highlights, offers [{title, text}], ship_date, ship_message, delivery_estimate, warranty, country_of_origin, is_new, breadcrumb [{name, url}], notes. ${PRICES} ${STOCK} Full tech spec sheets, review texts and images are not returned. An unknown product is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("An HP Store product link as items[].url gives it, e.g. https://www.hp.com/us-en/shop/pdp/hp-officejet-pro-8125-all-in-one-printer. Send url or slug."),
      slug: z.string().min(1).max(300).optional()
        .describe("An HP Store product page name as items[].slug gives it (the part of the link after /pdp/), e.g. hp-officejet-pro-8125-all-in-one-printer. Send url or slug."),
    },
    post("product"),
  );
}
