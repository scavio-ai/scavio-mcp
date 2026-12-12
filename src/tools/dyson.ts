import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/dyson.ts: Dyson's own shops (dyson.com and its country shops: machines, accessories and
// spare parts), 17 countries (+ language where a shop has several: ca en / fr, be fr / nl, ch de / fr / it), each in its
// own language and currency. 1 credit on every tool. Rules the backend enforces and zod here does not: language must be
// one the country has; search needs query or filters (filters alone list a whole category); filters keys are the facet
// ids type, category, color, compatibility (at most 10 values each; type is machines, accessories, spare_parts or
// content); product takes exactly one of id or url, the url must be a product link on a Dyson shop served here and
// country / language must agree with it. An unknown product is a charged 404. Usually 2 to 8 s, allow 60 s. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = [
  "relevance",
  "discount",
  "name_asc",
  "name_desc",
  "machines_first",
  "accessories_first",
  "spare_parts_first",
  "content_first",
] as const;

const SITE = "Dyson's own shop (dyson.com and its country shops)";
const MARKETS =
  "Shops by country: us (default, USD), gb (GBP), ca (CAD; English, or French with language fr), ie, de, fr, it, es, nl, at, fi, pt (EUR), be (EUR; French, or Dutch with language nl), ch (CHF; German, or French / Italian with language fr / it), dk (DKK), se (SEK), no (NOK), each in its own language and currency.";
const PRICES =
  "Prices are as shown by Dyson in the shop's currency: price is the price it asks now and was_price the price it shows struck through next to it (null when it shows only one); price_text, was_price_text and savings_text are the site's own text. Where Dyson hides its was / now pricing for an item, only the price it asks is returned. Savings are never computed.";
const STOCK =
  "in_stock is true when Dyson shows the item in stock (stock_status inStock or lowStock, the site's own status); stock_band is the site's own stock code, returned as shown; there are no unit counts. new, discontinued and notify_me are the site's own flags.";
const RATING =
  "rating is {average, count, distribution} (the count per star, 1 to 5) as Dyson shows it; a product family can share one rating.";
const ITEM =
  "{id, type, name, url, image, price, price_text, was_price, was_price_text, savings_text, in_stock, stock_status, stock_band, new, discontinued, notify_me, category, categories, highlights, rating, warranty, promotion}";
const TIME = "Usually 2 to 8 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Dyson.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), gb, ca, ie, de, fr, it, es, nl, be, ch, at, dk, se, no, fi or pt: the shop, in its own language and currency.");
const language = z.string().min(2).max(10).optional()
  .describe("Only where the shop has several languages: ca en (default) or fr; be fr (default) or nl; ch de (default), fr or it. Every other shop has one; leave it out.");
const filterValue = z.string().min(1).max(120);

export function registerDysonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/dyson/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_dyson",
    `What ${SITE} finds for the words typed, or a whole category when only filters are sent: vacuums, hair care, air purifiers, fans, heaters, lighting, refurbished machines, accessories and spare parts. Up to 48 rows a page (20 by default, as on Dyson's own page) with the site's total, the price as shown, the struck-through price and savings text, stock status and the site's stock code, new and discontinued flags, category, highlights, warranty, the site's offer text and the star rating with its counts; the site's filters with counts (type, category, color, compatibility; several values each) and its eight sorts. ${MARKETS} Returns store, country, language, currency, query, sort, filters, unmatched_filters, page, page_size, total, total_pages, count, has_more, items [${ITEM}], facets [{id, name, options [{value, name, count, selected}]}], sorts, notes. Send items[].id to get_dyson_product. ${PRICES} ${STOCK} ${RATING} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Dyson's search box or a product code, e.g. cordless vacuum. May be left out when filters are sent (lists a whole category)."),
      country,
      language,
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, the site's own order), discount (biggest discount first), name_asc, name_desc, machines_first, accessories_first, spare_parts_first or content_first."),
      filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
        .describe('The site\'s own filters, one value or a list per facet (several values of one facet match any of them): facets[].id to facets[].options[].value of an answer, e.g. {"type": "machines", "category": "Cordless vacuums"} or {"type": ["accessories", "spare_parts"]}. Facet ids: type (machines, accessories, spare_parts, content), category, color, compatibility. At most 10 values a facet. Values Dyson did not apply come back in unmatched_filters.'),
      page: z.number().int().min(1).max(100).optional()
        .describe("The page of results, 1 to 100 (default 1)."),
      page_size: z.number().int().min(1).max(48).optional()
        .describe("Rows per page, 1 to 48 (default 20, as on Dyson's own page)."),
    },
    post("search"),
  );

  server.tool(
    "get_dyson_product",
    `One product of ${SITE} by its code or link (a machine, an accessory or a spare part): the price as shown, the struck-through price and savings text, stock status and the site's stock code, new and discontinued flags, category, highlights, the main claim, warranty, the site's offer text, the star rating with its counts, what is in the box, the other versions Dyson links to it (colors, bundles) and the accessories and spare parts it lists for it (id and name only: send any of their ids here for its own price and stock). ${MARKETS} Returns store, country, language, currency, requested, product {${ITEM.slice(1, -1)}, short_name, main_claim, included_text, included_items [{id, name}], other_versions [{id, name}], compatible_accessories [{id, name}], compatible_spare_parts [{id, name}]}, notes. ${PRICES} ${STOCK} ${RATING} A product the shop does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(8).max(12).optional()
        .describe("Dyson's product code: items[].id of search_dyson or an id from included_items, other_versions, compatible_accessories or compatible_spare_parts, e.g. 626417-01. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a Dyson shop served here, e.g. https://www.dyson.com/vacuum-cleaners/cordless/v15/detect-yellow; its country and language are read from it (country / language, when sent, must agree)."),
      country,
      language,
    },
    post("product"),
  );
}
