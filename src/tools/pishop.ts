import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/pishop.ts: PiShop's own online stores for Raspberry Pi boards, kits and accessories,
// us (www.pishop.us, USD, default) and ca (www.pishop.ca, CAD), each with its own products, ids, category paths, prices
// and stock (PS_COUNTRIES). 1 credit on every tool. search and category: 20 items a page (PS_PAGE_SIZE), page 1 to 100
// (PS_MAX_PAGE), sorts PS_SEARCH_SORTS (relevance = default) and PS_CATEGORY_SORTS (no sort = the category's own
// default order), up to 3 filter ids (PS_MAX_FILTERS): one category (search only), one brand, in_stock=1. Rules the
// backend enforces and zod here does not: country and sort aliases; filter ids are category=<n>, brand=<n> or
// in_stock=1; the query needs letters or digits; category is a path or a store category link; product takes url or
// slug (url wins), the url a store product page; a store link sets the store, and a country that disagrees with a link
// is a 400. An unknown category or product is a charged 404. One backend time constant: TIME. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call.

const SEARCH_SORTS = ["relevance", "featured", "newest", "bestselling", "name_asc", "name_desc", "rating", "price_asc", "price_desc"] as const;
const CATEGORY_SORTS = ["featured", "newest", "bestselling", "name_asc", "name_desc", "rating", "price_asc", "price_desc"] as const;

const SITE = "PiShop's own online store (Raspberry Pi boards, kits and accessories)";
const MARKET =
  "Two PiShop stores: us (www.pishop.us, USD, default) and ca (www.pishop.ca, CAD), each with its own products, ids, category paths, prices and stock.";
const PRICES =
  "Prices are as shown by PiShop, before tax: price is the price the listing shows and regular_price the struck price it shows next to a sale price (null when it shows none). Savings are never computed.";
const AVAILABILITY =
  "availability is in_stock or out_of_stock as each listing shows it (Notify Me for an item out of stock); has_add_ons marks an item listed with Choose Options (it has Essential extras to pick). Send an item's slug to get_pishop_product for the exact units shown as available.";
const ITEM = "{id, name, slug, url, price, regular_price, summary, availability, has_add_ons}";
const LISTING =
  "sort, filters, page, pages, per_page, total, count, has_next_page, items [" + ITEM + "], facets [{id, name, more, values [{id, name, selected}]}], sorts";
const TIME = "Usually 2 to 15 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with PiShop or Raspberry Pi.";

const country = z.string().min(2).max(20).optional()
  .describe("The PiShop store: us (www.pishop.us, prices in USD, default) or ca (www.pishop.ca, prices in CAD). With a store link as category or url, the link's store is used; leave it out or send that store.");
const page = z.number().int().min(1).max(100).optional()
  .describe("Page number, 1 (default) to 100; 20 items a page.");

export function registerPishopTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/pishop/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_pishop",
    `One page of ${SITE} search for the words typed: Raspberry Pi boards, Pico, Compute Modules, HATs, kits, displays, cases, power supplies and other maker parts (e.g. raspberry pi 5, pico 2 w, compute module 5, nvme hat or a part number such as SC1432). Up to 20 items a page in PiShop's relevance order or by featured, newest, best selling, name, review rating or price, narrowed to items in stock, one brand or one category, with PiShop's total and page count and the filter panel's values. ${MARKET} Returns store, country, currency, site, query, no_match, ${LISTING}, notes. total is PiShop's own count and can include products it does not list, so a page can hold fewer than 20 items. Words PiShop matches nothing for answer no_match true with no items (charged). ${PRICES} ${AVAILABILITY} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search words, as typed in PiShop's own store search, e.g. raspberry pi 5, pico 2 w, compute module 5, nvme hat or a part number such as SC1432."),
      page,
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default), featured, newest, bestselling, name_asc, name_desc, rating (review rating), price_asc or price_desc: the sorts of PiShop's own sort menu."),
      filters: z.array(z.string().min(1).max(40)).max(3).optional()
        .describe("Up to 3 filter ids as facets[].values[].id of an earlier answer lists them: one category (e.g. category=24), one brand (e.g. brand=38) and in_stock=1 (items PiShop lists as in stock)."),
      country,
    },
    post("search"),
  );

  server.tool(
    "get_pishop_category",
    `One page of a category of ${SITE} (e.g. raspberry-pi/pi-boards, power, power/power-supplies) by its path or link, up to 20 items a page in the category's own default order or by featured, newest, best selling, name, review rating or price, narrowed to items in stock or one brand, with the category name, its path and whether a further page exists. Same item fields as search_pishop. ${MARKET} Returns store, country, currency, site, category, name, url, ${LISTING}, breadcrumb [{name, path}], notes. PiShop shows no total for a category: total and pages are null and has_next_page says whether a further page exists. Send a breadcrumb[].path as category for that category; send items[].slug to get_pishop_product for the full product. An unknown category is a charged 404. ${PRICES} ${AVAILABILITY} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(400)
        .describe("A category path as breadcrumb[].path gives it, e.g. raspberry-pi/pi-boards, power or power/power-supplies, or a PiShop category link such as https://www.pishop.us/product-category/power/. Each store has its own category paths."),
      page,
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("featured, newest, bestselling, name_asc, name_desc, rating (review rating), price_asc or price_desc; leave it out for the category's own default order, which PiShop sets per category."),
      filters: z.array(z.string().min(1).max(40)).max(2).optional()
        .describe("Up to 2 filter ids as facets[].values[].id of an earlier answer lists them: one brand (e.g. brand=41) and in_stock=1 (items PiShop lists as in stock)."),
      country,
    },
    post("category"),
  );

  server.tool(
    "get_pishop_product",
    `One product page of ${SITE} by its link or slug: product id, SKU, MPN, UPC and GTIN where given, name, brand, condition, model and other details, price, the struck price next to a sale price and a retail price where shown, the units shown as available to sell and on hand, PiShop's in-stock and purchasable flags, the stock wording and backorder figures, the Essential extras add-ons with their own product ids, SKUs and in-stock flags, the description's opening paragraph and spec lists, the category path, and the star rating, review count and reviews the page shows (rating, title, date, text). ${MARKET} Returns store, country, currency, site, id, sku, mpn, upc, gtin, name, slug, url, brand, condition, details [{name, value}], summary, features, price, regular_price, retail_price, stock, on_hand, in_stock, stock_label, purchasable, backorder_units, unlimited_backorder, add_ons [{name, product_id, sku, in_stock}], breadcrumb [{name, path}], rating_stars, review_count, reviews [{rating, title, date, text}], notes. Prices are as shown by PiShop on the product page, before tax; a product that shows no price has every price field null. Savings are never computed. Reviewer names are never returned; only the reviews the page shows. Images are not returned. An unknown product is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      slug: z.string().min(1).max(300).optional()
        .describe("A PiShop product page name as items[].slug gives it (the part of the link after /product/), e.g. raspberry-pi-5-8gb. Send slug or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A PiShop product link as items[].url gives it, e.g. https://www.pishop.us/product/raspberry-pi-5-8gb/. The link's store is used."),
      country,
    },
    post("product"),
  );
}
