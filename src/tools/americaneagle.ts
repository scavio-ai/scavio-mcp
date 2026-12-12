import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/americaneagle.ts: American Eagle and Aerie (ae.com, one site for both brands: jeans,
// clothing, intimates, activewear), 3 markets by `country` + `language`: us (en, USD), ca (en or fr, CAD), mx (es or en,
// MXN); the first language is each country's default. Mexico has its own catalog: a US product id can be a charged
// not-found there. 1 credit on every tool. No keyword search and no suggestions: list by category, narrow with filters and
// sorts. Rules the backend enforces and zod here does not: language must be one the country has; product ids look like
// 0117_6981_483; listing ids are catNNNN, clrcatNNNN, mens, womens or brg_dyn_ + 10 characters (brand landing pages
// cat4840006 / cat200005 are refused); sort is featured, price_asc, price_desc, newest or online_exclusives (aliases
// relevance, new_arrivals, online_only accepted); filters are facet ids (letters, digits, _ and spaces) with at most 10
// facets and 20 values each, a value holding no | or ,; brand is ae or aerie; product takes id or url (both only when
// they name the same product), category exactly one of id or url; a link must be https on www.ae.com in a served market
// and agree with country / language when those are sent too. A product or listing the store does not have is a charged
// 404. Usually 2 to 12 s; allow 60 s (backend TIME). No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SITE = "American Eagle and Aerie (ae.com: American Eagle and Aerie jeans, clothing, intimates and activewear)";
const MARKETS =
  "Markets: us (default; English; USD), ca (CAD; English, or French with language fr) and mx (MXN; Spanish, or English with language en). Mexico has its own catalog: a US product id can be a not-found there.";
const PRICES =
  "Prices are as shown by American Eagle in the market's currency: price is the price it asks now and list_price the higher list price it shows next to a sale price (null when it shows one price). promotions are the site's own offer texts and never change a price. Savings are never computed.";
const NO_SEARCH =
  "Keyword search and search suggestions are not offered: list by category and narrow with the site's filters and sorts.";
const TIME = "Usually 2 to 12 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with American Eagle Outfitters.";

const SORTS = ["featured", "price_asc", "price_desc", "newest", "online_exclusives"] as const;

const country = z.string().min(2).max(10).optional()
  .describe("us (default, USD), ca (CAD) or mx (MXN): the store's market. With a link, its market is read from the link (country, when sent, must agree).");
const language = z.string().min(2).max(10).optional()
  .describe("us en; ca en (default) or fr; mx es (default) or en. Leave it out for the market's default.");
const filterValue = z.string().min(1).max(200);

export function registerAmericaneagleTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/americaneagle/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_americaneagle_product",
    `One product of ${SITE} by its id or link, one color of a style: name, brand, gender, color, the price asked now and the list price during a sale, the lowest and highest price over its sizes, every size with its own price, list price and the site's own online stock level for that size as shown (available, few_left for "Only a Few Left Online", sold_out; no unit counts), the style's other colors with their ids, the site's labels and offer texts, description, details, materials, fit notes, category, breadcrumbs and images. ${MARKETS} Returns store, country, language, currency, requested, id, style_id, color_id, name, brand, gender, color, url, price, list_price, price_range {min, max}, clearance, sold_out, coming_soon, online_only, flags, promotions, description, details, materials, fit, category {name, id}, breadcrumbs, colors [{id, name, url, image}], images, size_count, available_sizes, sizes [{sku, size, size_code, price, list_price, online_only, stock_level, stock_status}], notes. ${PRICES} Not offered: store pickup or store stock, reviews. A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(13).max(20).optional()
        .describe("The product id, one color of a style: items[].id of get_americaneagle_category or colors[].id of an answer, the last part of a product link, e.g. 0117_6981_483. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on ae.com, e.g. https://www.ae.com/us/en/p/men/jeans/slim-fit-jeans/ae-slim-jean/0117_6981_483; its market is read from it."),
      country,
      language,
    },
    post("product"),
  );

  server.tool(
    "get_americaneagle_category",
    `One listing of ${SITE} by its id or link, such as women's jeans, Aerie bras, new arrivals or clearance: the listing's first 30 items in the site's order for the sort and filters sent, with the site's total for the whole listing (no further pages: narrow with filters or a sort to reach other items), its filters with counts (category, size, color, price, brand, fit and more), its five sorts and its sub-listings. Each item has its id (one color of a style), name, brand, link, price, list price, clearance, sold-out and coming-soon flags, the site's labels and offer texts, image and the style's other colors. ${NO_SEARCH} ${MARKETS} Returns store, country, language, currency, id, name, brand, sort, filters, unmatched_filters, total, count, items [{id, name, brand, url, price, list_price, clearance, sold_out, coming_soon, flags, promotions, image, colors [{id, name, url, image}]}], facets [{id, name, options [{value, name, group, count, selected}]}], sorts, subcategories [{name, url, id}], breadcrumbs, notes. Send items[].id to get_americaneagle_product. ${PRICES} A listing the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(4).max(20).optional()
        .describe("A listing id as get_americaneagle_categories gives it (categories[].id, children[].id) or subcategories[].id of an answer, e.g. cat870009. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on ae.com, e.g. https://www.ae.com/us/en/c/aerie/clothing/cat870009; its market, filter and sort are read from it."),
      country,
      language,
      sort: z.enum(SORTS).optional()
        .describe("featured (default, the site's own order), price_asc, price_desc, newest (new arrivals) or online_exclusives (online only)."),
      filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(20)])).optional()
        .describe('The site\'s own filters, one value or a list per facet (several values of one facet match any of them): facets[].id to facets[].options[].value of an answer, e.g. {"Color": "black"} or {"Size": ["Bottoms#S#3240", "Bottoms#M#3380"]}. Facets differ by listing (Color, Size, brand, product_l4categoryname, sale_price_AEO_US and more). Up to 10 facets and 20 values each; a value cannot contain | or ,. Values the site did not apply come back in unmatched_filters.'),
    },
    post("category"),
  );

  server.tool(
    "get_americaneagle_categories",
    `The main menu of ${SITE} for one brand: its top links and, under each, the links of its columns, each listing with the id to send to get_americaneagle_category (listing true); other links are pages without a product grid and come with their url only. Pick brand ae (American Eagle, the default) or aerie (Aerie). ${MARKETS} Returns store, country, language, currency, brand, count, categories [{name, url, id, listing, children [{name, url, id, listing, group}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      brand: z.enum(["ae", "aerie"]).optional()
        .describe("ae (American Eagle, the default) or aerie (Aerie)."),
      country,
      language,
    },
    post("categories"),
  );
}
