import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/michaelkors.ts: Michael Kors' own shops (michaelkors.com and its country shops:
// handbags, wallets, watches, jewelry, shoes, clothing and the outlet section), 5 countries (+ language where a shop has
// two: us en / es, ca en / fr). Not the Michaels craft stores (platform key michaels). 1 credit on every tool. Rules the
// backend enforces and zod here does not: language must be one the country has; sort must be one the shop offers (us / ca:
// featured, new_arrivals, price_asc, price_desc, top_rated; de / fr: best_matches, featured, new_arrivals, price_asc,
// price_desc; gb: best_matches, featured, price_asc, price_desc; relevance everywhere); filters are facet ids (letters,
// digits and _) with at most 6 facets and 10 values each; price_min <= price_max; query must hold a letter or a digit;
// category serves the us and ca shops only (gb, de, fr get a 400 pointing to search) and takes exactly one of id or url,
// the url must be a category link on www.michaelkors.com (the us shop in English; other shops go by id, ids are shared
// across shops); product takes exactly one of id or url, the url must be a product link on a shop served here and
// country / language must agree with it. A category or product the shop does not have is a charged 404. Usually 2 to 10 s
// (the gb, de and fr shops up to 20 s), allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SEARCH_SORTS = ["relevance", "best_matches", "featured", "new_arrivals", "price_asc", "price_desc", "top_rated"] as const;
const CATEGORY_SORTS = ["relevance", "featured", "new_arrivals", "price_asc", "price_desc", "top_rated"] as const;

const SITE = "Michael Kors' own shop (michaelkors.com and its country shops: handbags, wallets, watches, jewelry, shoes, clothing and the outlet section)";
const MARKETS =
  "Shops: us (default; English, or Spanish with language es; USD), ca (CAD; English, or French with language fr), gb (GBP, English), de (EUR, German) and fr (EUR, French), each in its own language and currency.";
const PRICES =
  "Prices are as shown by Michael Kors in the shop's currency: price is the price it shows now (the lowest when it shows a range across colors or sizes, price_max the highest) and was_price the price it shows struck through; price_text, was_price_text and discount_text are the site's own text, and promotions its own offer callouts, returned as shown (an extra reduction they name is not applied to price). Savings are never computed.";
const LINE =
  "brand_line is the line Michael Kors names on the item (Michael Kors Collection, MICHAEL Michael Kors, Michael Kors Outlet, Michael Kors); outlet items are sold on the same shop.";
const ROW = "{id, style_id, name, brand_line, url, image, price, price_max, price_text, was_price, was_price_text, discount_text, promotions, colors [{id, name}]}";
const LISTING_OUT = `sort, filters, price_min, price_max, unmatched_filters, page, page_size, total, total_pages, count, has_more, items [${ROW}], facets [{id, name, options [{value, name, group, count, selected}]}], sorts, notes`;
const TIME = "Usually 2 to 10 s (the gb, de and fr shops up to 20 s); allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Michael Kors.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb, de or fr: the shop, in its own language and currency (USD, CAD, GBP, EUR).");
const language = z.string().min(2).max(10).optional()
  .describe("Only where the shop has two languages: us en (default) or es; ca en (default) or fr. gb is English, de German, fr French; leave it out there.");
const filterValue = z.string().min(1).max(120);
const listing = {
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
    .describe('The site\'s own filters, one value or a list per facet (several values of one facet match any of them): facets[].id to facets[].options[].value of an answer, e.g. {"color_family_label": "Black"} or {"refinement_bag_group": ["jet_set", "hamilton"]}. Facets differ by listing (color_family_label, gender, refinement_gift_category, refinementSize, refinement_bag_size, refinement_bag_group and more). Up to 6 facets and 10 values each; values the site did not apply come back in unmatched_filters.'),
  price_min: z.number().min(0).max(1000000).optional()
    .describe("Lowest price, in the shop's currency."),
  price_max: z.number().min(0).max(1000000).optional()
    .describe("Highest price, in the shop's currency."),
  page: z.number().int().min(1).max(100).optional()
    .describe("The page of results, 1 to 100 (default 1)."),
  page_size: z.number().int().min(1).max(48).optional()
    .describe("Rows per page, 1 to 48 (default 12, as on the site's own page)."),
};

export function registerMichaelkorsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/michaelkors/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_michaelkors",
    `What the search of ${SITE} finds for the words typed. Up to 48 rows a page (12 by default, as on the site's own page) with the site's total, the price as shown (a range when colors or sizes differ), the struck-through price, the site's discount text and offer callouts, the line it names and the other colors of each style; the site's filters with counts (color, category, size, gender, bag group and more), a price range and the shop's own sorts. ${MARKETS} Returns store, country, language, currency, query, ${LISTING_OUT}. Send items[].id to get_michaelkors_product. ${PRICES} ${LINE} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the Michael Kors search box, e.g. crossbody."),
      country,
      language,
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default, the site's own order) or one the shop offers: us and ca featured, new_arrivals, price_asc, price_desc, top_rated; de and fr best_matches, featured, new_arrivals, price_asc, price_desc; gb best_matches, featured, price_asc, price_desc. sorts in an answer lists them."),
      ...listing,
    },
    post("search"),
  );

  server.tool(
    "get_michaelkors_category",
    `One category of ${SITE} by its id or link (e.g. women's crossbody bags, outlet totes, sale, men's watches): the same rows, filters, price range and sorts as search_michaelkors, with the category's id and title. Shops: us (default; English, or Spanish with language es; USD) and ca (CAD; English, or French with language fr) only; for gb, de and fr use search_michaelkors. A link is read on the us shop in English; for the other shops and languages send the id (category_id of an answer; the same ids serve the us and ca shops in every language). Returns store, country, language, currency, requested, category_id, title, ${LISTING_OUT}. ${PRICES} ${LINE} A category the shop does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(1).max(80).optional()
        .describe("A category id as Michael Kors names it: category_id of an earlier answer, e.g. womens-crossbody-bags or mens-watches. Use id for us es, ca en and ca fr. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on www.michaelkors.com (the us shop in English), e.g. https://www.michaelkors.com/women/handbags/crossbody-bags/."),
      country: z.string().min(2).max(10).optional()
        .describe("us (default, USD) or ca (CAD): the shops whose categories are served."),
      language,
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("relevance (default, the site's own order), featured, new_arrivals, price_asc, price_desc or top_rated."),
      ...listing,
    },
    post("category"),
  );

  server.tool(
    "get_michaelkors_product",
    `One product of ${SITE} by its id or link: name, the line it belongs to, UPC (once a variant is picked), the price as shown, the struck-through price and the site's discount figure, availability flags and messages, every color and size with the site's selectable and in-stock flags (online), the offer callouts, the item's details (materials, measurements), pictures and the review average with its count. Send color and size (their ids) to pick one variant, whose id, UPC, price and availability then come back. store_pickup_offered is the site's flag that it offers store pickup for the item (no store stock is returned). ${MARKETS} Returns store, country, language, currency, requested, unmatched, product {id, style_id, type, name, brand_line, upc, url, currency, price, price_max, price_text, was_price, was_price_text, discount_percent, available, ready_to_order, availability_messages, in_stock_date, preorder, coming_soon, final_sale, store_pickup_offered, color, size, colors [{id, name, selected, selectable, in_stock}], sizes [{id, name, selected, selectable, in_stock}], promotions, details, images, rating {average, count}}, notes. ${PRICES} ${LINE} Not offered: store stock, stores, review texts. A product the shop does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(5).max(40).optional()
        .describe("Michael Kors' product id: items[].id of search_michaelkors or get_michaelkors_category (style and color, e.g. 35S5SV6T7B_1596), a style id (35S5SV6T7B) or a variant id. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a Michael Kors shop served here, e.g. https://www.michaelkors.com/voyager-large-color-block-signature-logo-tote-bag/35S5SV6T7B.html; its country, language and selected color are read from it (country / language, when sent, must agree)."),
      color: z.string().min(1).max(24).optional()
        .describe("A color id from colors[].id of an answer, e.g. 2615."),
      size: z.string().min(1).max(24).optional()
        .describe("A size id from sizes[].id of an answer, e.g. 7_dot_5 (a shoe size such as 7.5 is accepted too)."),
      country,
      language,
    },
    post("product"),
  );
}
