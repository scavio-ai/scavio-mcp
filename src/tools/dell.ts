import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/dell.ts: Dell's own online store (laptops, desktops, monitors, accessories and the
// other brands Dell sells), 7 markets (DELL_COUNTRIES): us (USD), ca (CAD), gb (GBP), de (EUR, German store), fr (EUR,
// French store), au (AUD), jp (JPY, Japanese store), each its own store, prices and language. 1 credit on every tool.
// search: 12 items a page (DELL_PAGE_SIZE), page 1 to 50 (DELL_MAX_PAGE), sorts relevance / price_asc / price_desc
// (DELL_SORTS), up to 10 refinement ids (DELL_MAX_FILTERS) from facets[].values[].id. deals: us only, categories
// DELL_DEAL_CATEGORIES. Rules the backend enforces and zod here does not: sort and country aliases (uk = gb,
// price_low_to_high ...); a filter id must be lowercase letters, digits and single separators; product url must be a Dell
// store product page (/spd/ for a computer configuration, /apd/ for an accessory, monitor or other-brand item) and a
// country that disagrees with the link is a 400; deals in another country is a 400. A configuration Dell no longer
// offers, or an item it does not list, is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP
// SDK would post a defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc"] as const;
const DEAL_CATEGORIES = ["all", "laptop-deals", "desktop-deals", "gaming-pc-deals", "monitor-deals", "pc-accessories-deals", "business-deals"] as const;

const SITE = "Dell's own online store";
const MARKETS =
  "Markets: us (USD), ca (CAD), gb (GBP), de (EUR, German store), fr (EUR, French store), au (AUD) and jp (JPY, Japanese store), each in its own currency and language.";
const PRICES =
  "Prices are as shown by Dell: the price asked now and, when Dell shows one, the struck-through compare price with Dell's own label for it (Estimated Value in the US store) and the saving Dell shows. Savings are never computed. price is null when Dell shows no price for an item (some business systems); price_excluding_tax and tax_note are as Dell shows them.";
const ITEM =
  "{id, name, url, model_code, image, price, compare_price, compare_price_label, savings, savings_percent, price_excluding_tax, tax_note, availability, deal, rating, review_count, specs [{name, value}], promo}";
const TIME = "Usually 4 to 15 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Dell, XPS or Alienware.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb (uk is accepted), de, fr, au or jp: the store, in its own currency and language.");

export function registerDellTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/dell/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_dell",
    `One page of ${SITE} search for the words typed (12 items a page, pages 1 to 50): Dell computers, monitors, accessories and the other brands Dell sells, in Dell's relevance order or by price, narrowed by Dell's own filters, with Dell's total and page count and every filter of the page with its value counts. Each item with its id (a computer appears once per configuration), name, link, model code, image, price, compare price with Dell's own label and the saving shown, availability (available or out_of_stock as Dell marks it, null when it shows neither), Dell's deal flag, rating and review count, key spec lines and the item's own promo text as shown (promo text such as student pricing is not the price). ${MARKETS} Returns store, country, currency, query, sort, filters, page, page_size, pages, total, count, no_match, items [${ITEM}], facets [{id, name, values [{id, name, count, selected}]}], sorts, notes. total is Dell's figure for the words and filters and can differ from one page to the next. Words Dell matches nothing for answer no_match true with no items. Send items[].url to get_dell_product. ${PRICES} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search words, as typed in Dell's own store search, e.g. laptop, monitor, docking station."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, Dell's order), price_asc or price_desc: the sorts of Dell's own Sort By menu."),
      filters: z.array(z.string().min(1).max(120)).max(10).optional()
        .describe("Up to 10 refinement ids as facets[].values[].id of an earlier answer lists them, e.g. xps-product-line, 16-gb-memory, 1001-3000-price (price bands are filters). Ids from different facets narrow the results the way Dell's own filter panel does."),
      page: z.number().int().min(1).max(50).optional()
        .describe("Page of 12 items, 1 to 50 (default 1)."),
      country,
    },
    post("search"),
  );

  server.tool(
    "get_dell_product",
    `One product page of ${SITE} by its link (items[].url of search_dell or get_dell_deals; the market is read from the link). A computer page is one configuration: the configurations the page shows with their price, compare price, savings, deal flag, promo text and spec lines, and configurations_offered, the number of configurations Dell gives for the model (it can be more than the page shows). An accessory, monitor or other-brand item comes with its GTIN and manufacturer part number. Both with name, brand, model, category path, price, compare price, savings, availability and Dell's own stock state and hot-deal flag, the tech specs, rating and rating count, and the newest reviews the page carries (up to 10: title, text, rating, date and Dell's verified-buyer mark; no reviewer names), plus images. ${MARKETS} Returns store, country, currency, id, kind (system or accessory), name, brand, model, model_code, manufacturer_part_number, gtin, url, category, price, compare_price, compare_price_label, savings, price_excluding_tax, availability, stock_status, hot_deal, configurations_offered, configurations [{id, url, price, compare_price, compare_price_label, savings, deal, promo, specs, selected}], rating, rating_count, review_count, reviews [{title, text, rating, date, verified_buyer}], tech_specs [{group, name, value}], images, notes. ${PRICES} A configuration Dell no longer offers, or an item it does not list, is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000)
        .describe("A Dell product page link as items[].url gives it: a computer configuration (.../shop/<category>/spd/<model>/<configuration>, e.g. https://www.dell.com/en-us/shop/laptop-computers/spd/dell16laptopdc16250/dc16250_fixed_16) or an accessory, monitor or other-brand item (.../shop/<category>/apd/<name>/<id>/...)."),
      country: z.string().min(2).max(10).optional()
        .describe("Optional: the market is read from the link; if sent it must agree with it."),
    },
    post("product"),
  );

  server.tool(
    "get_dell_deals",
    `The items of one of Dell's own deals pages in the US store, in Dell's order, up to 36: the deals home (all) or laptop, desktop, gaming PC, monitor, PC accessory or business deals, with the same item fields as search_dell and Dell's total for the page (it can be higher than the items listed). US store only (USD); other countries answer a 400 (use search_dell there). Returns store, country, currency, category, title, total, count, items [${ITEM}], notes. Send items[].url to get_dell_product. ${PRICES} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.enum(DEAL_CATEGORIES).optional()
        .describe("all (default, Dell's deals home), laptop-deals, desktop-deals, gaming-pc-deals, monitor-deals, pc-accessories-deals or business-deals: the pages of Dell's own deals menu."),
      country: z.string().min(2).max(10).optional()
        .describe("us (the only market offered for deals; may be left out)."),
    },
    post("deals"),
  );
}
