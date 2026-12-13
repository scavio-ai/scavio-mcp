import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/corsair.ts: Corsair's own online store (keyboards, mice, headsets, PC components and
// cases, power supplies, cooling, memory, streaming gear, incl. the Elgato and SCUF items it sells), 11 store-languages in
// 10 countries (CORSAIR_MARKETS): us (USD), ca (CAD, en or fr), gb (GBP), de, fr, es, it (EUR, own language), pl (PLN),
// se (SEK), jp (JPY). 1 credit on every tool. search: one page of up to 36 items (CORSAIR_SEARCH_SIZE) in Corsair's
// relevance order, no paging, sort or filters. category: up to 24 items (CORSAIR_CATEGORY_SIZE), page 1 only, sorts
// CORSAIR_SORTS, up to 6 filter ids (CORSAIR_MAX_FILTERS) from facets[].values[].id. Rules the backend enforces and zod
// here does not: country and sort aliases (uk = gb, price_low_to_high ...); language is en or fr for ca and the store's
// own language elsewhere; a category is one to three lowercase slugs or a store category link; product takes url or sku
// (url wins), the url a store product page; a country or language that disagrees with a link is a 400. An unknown
// category or a SKU the store does not list is a charged 404. One backend time constant: TIME. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call.

const SORTS = ["featured", "newest", "popular", "price_asc", "price_desc"] as const;

const SITE = "Corsair's own online store";
const MARKETS =
  "Markets: us (USD), ca (CAD, English or French), gb (GBP), de, fr, es and it (EUR, each in its own language), pl (PLN), se (SEK) and jp (JPY), each in its own currency and language. Product names come in the store's language; tech spec labels are in English in every store.";
const PRICES =
  "Prices are as shown by Corsair: price is the current price, regular_price the original price Corsair shows next to it and discount the saving it shows (null when it shows none). Savings are never computed. Every price field is null when Corsair shows no price for an item.";
const STOCK =
  "stock_status is Corsair's own stock state; inventory is the unit figure in Corsair's own product data, as given (it can be 0 or below for an item sold on backorder, and Corsair's European stores share one figure, as do its US and Canadian stores); backorder carries the ship dates Corsair shows for an item sold on backorder; delivery_days is Corsair's own delivery estimate. Online store only: no store stock.";
const ITEM =
  "{sku, name, url, brand, kind, price, regular_price, discount, price_max, stock_status, inventory, backorder {ships_from, ships_by}, not_sellable, badge, label, free_shipping, delivery_days, variant_count, categories [{name, slug}], bundle_items [{sku, name, quantity, msrp, bundle_price, final_bundle_price}], image}";
const TIME = "Usually 3 to 12 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Corsair, Elgato or SCUF.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb (uk is accepted), de, fr, es, it, pl, se or jp: the store, in its own currency and language.");
const language = z.string().min(2).max(10).optional()
  .describe("en (default) or fr for ca. Every other store answers in its own language; leave it out there.");

export function registerCorsairTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/corsair/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_corsair",
    `Up to 36 items of ${SITE} search for the words typed (one page), in Corsair's relevance order, with Corsair's total for the words: Corsair keyboards, mice, headsets, PC components, its Elgato and SCUF items, bundles and refurbished items. Each item with its SKU, name in the store's language, link, brand, kind (bundles with their bundle items and Corsair's own MSRP, bundle price and final bundle price per item), price, regular price and discount as shown, stock state, inventory units, backorder ship dates, badge, delivery estimate, variant count, categories and image (null for some rows). Search offers no further pages, sorts or filters: use get_corsair_category for sorted and filtered listings. ${MARKETS} Returns store, country, language, currency, query, total, count, no_match, items [${ITEM}], notes. Words Corsair matches nothing for answer no_match true with no items. Send items[].url or items[].sku to get_corsair_product. ${PRICES} ${STOCK} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search words, as typed in Corsair's own store search, e.g. keyboard, headset, power supply, K70."),
      country,
      language,
    },
    post("search"),
  );

  server.tool(
    "get_corsair_category",
    `Up to 24 items of one category of ${SITE} (one page; Corsair answers page 1 only), in Corsair's featured order, newest, popular or by price, narrowed by up to 6 of Corsair's own filters, with Corsair's total for the category and filters, every filter of the category with its value counts and the sorts of the page. Same item fields as search_corsair. ${MARKETS} Returns store, country, language, currency, category, title, sort, filters, filters_ignored (filter ids Corsair did not apply to this category; the items are listed without them), total, count, items [${ITEM}], facets [{id, name, values [{id, name, count, selected}]}], sorts, notes. An unknown category is a charged 404. Send items[].url or items[].sku to get_corsair_product. ${PRICES} ${STOCK} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(300)
        .describe("A category slug as items[].categories[].slug gives it, e.g. keyboards, gaming-headsets, gaming-mouse, psu or keyboards/tkl-keyboards, or a Corsair category link such as https://www.corsair.com/us/en/c/keyboards (the store is read from the link)."),
      sort: z.enum(SORTS).optional()
        .describe("featured (default, Corsair's order), newest, popular, price_asc or price_desc: the sorts of Corsair's own Sort By menu."),
      filters: z.array(z.string().min(1).max(200)).max(6).optional()
        .describe("Up to 6 filter ids as facets[].values[].id of an earlier answer lists them, e.g. headphone-type=wireless or stock_status=true. Ids from different facets narrow the results the way Corsair's own filter panel does."),
      country,
      language,
    },
    post("category"),
  );

  server.tool(
    "get_corsair_product",
    `One product of ${SITE} by its link or SKU: name in the store's language, price, regular price and discount as shown, stock state and the page's availability, inventory units, backorder ship dates, badge, delivery estimate, categories, options (colour, layout, wattage) with each variant's SKU, link, price and stock state, bundle contents, tech specs and images. ${MARKETS} Returns store, country, language, currency, sku, name, url, brand, kind, price, regular_price, discount, price_max, stock_status, availability, inventory, backorder {ships_from, ships_by}, not_sellable, badge, label, free_shipping, delivery_days, categories, options [{name, values}], variants [{sku, options, url, price, regular_price, discount, stock_status, selected}], bundle_items, tech_specs [{name, value}], images, notes. Ratings and reviews are not offered. A SKU the store does not list is a charged 404. ${PRICES} ${STOCK} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Corsair product link as items[].url gives it, e.g. https://www.corsair.com/us/en/p/keyboards/ch-91d401m-na/k65-plus-wireless-75-rgb-mechanical-gaming-keyboard-cyberpunk-2077-arasaka-white-edition-ch-91d401m-na (the store is read from the link; country and language, if sent, must agree with it). Send url or sku."),
      sku: z.string().min(2).max(80).optional()
        .describe("A Corsair SKU as items[].sku gives it, e.g. CH-91D401M-NA, looked up in the store of country and language."),
      country,
      language,
    },
    post("product"),
  );
}
