import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/lululemon.ts: lululemon (shop.lululemon.com: its yoga and running clothing, leggings,
// shoes and bags), 3 markets by `country` + `language`: us (en, USD, default), ca (en or fr, CAD) and au (en, AUD,
// www.lululemon.com.au); the first language is each country's default, every other country site is not served. 1 credit
// on every tool. search: 20 a page, total and corrected_query on page 1 only; no search filters. category: 40 a page,
// facets whose options are listing ids of their own. Rules the backend enforces and zod here does not: language must be
// one the country has; query must hold a letter or a digit; sort is featured, new_arrivals, top_rated, price_desc or
// price_asc (aliases such as relevance, new, newest accepted); page 1 to 50; product ids are 6 to 16 lowercase letters and
// digits (e.g. i4goprzy85), older /_/prod<number> links are refused; listing ids are <slug>/<id> with the id starting n1
// (e.g. women-leggings/n1udsq, /c/ prefix accepted); product takes id or url (both only when they name the same product),
// category exactly one of id or url; a link must be https on shop.lululemon.com (us, /en-ca, /fr-ca) or
// www.lululemon.com.au/en-au and agree with country / language when those are sent too; a listing link's own sort and page
// are read unless sent. A product or listing the store does not have is a charged 404. Usually 2 to 12 s; allow 60 s
// (backend TIME). No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "lululemon (shop.lululemon.com: its yoga and running clothing, leggings, shoes and bags)";
const MARKETS =
  "Markets: us (default; English; USD), ca (CAD; English, or French with language fr) and au (AUD; English), each in its own currency. Other lululemon country sites are not served.";
const PRICES =
  "Prices are as shown by lululemon in the market's currency: the price it asks now and the higher list price it shows next to a sale price, such as a We Made Too Much markdown. Savings are never computed.";
const ITEM_FIELDS =
  "items [{id, name, url, category, price_min, price_max, list_price_min, list_price_max, on_sale, highlights, sizes, inseams, activities, color_count, colors [{style_id, color_id, name, price, list_price, available, image}]}]";
const TIME = "Usually 2 to 12 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with lululemon.";

const SORTS = ["featured", "new_arrivals", "top_rated", "price_desc", "price_asc"] as const;

const country = z.string().min(2).max(10).optional()
  .describe("us (default, USD), ca (CAD) or au (AUD): the store's market. With a link, its market is read from the link (country, when sent, must agree).");
const language = z.string().min(2).max(10).optional()
  .describe("us en; ca en (default) or fr; au en. Leave it out for the market's default.");
const sort = z.enum(SORTS).optional()
  .describe("featured (default, the site's own order; relevance for search), new_arrivals, top_rated, price_desc or price_asc.");
const page = z.number().int().min(1).max(50).optional()
  .describe("Page number, 1 to 50 (default 1).");

export function registerLululemonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/lululemon/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_lululemon",
    `Products of ${SITE} for the words sent, as its own search shows them: 20 a page in the site's order or one of its sorts. Page 1 carries the site's total and its spelling correction (corrected_query, the words it searched for); later pages give the items and has_next_page. Each item is one product with all its colors: the lowest and highest price asked now and list price over its colors, on_sale, the site's own labels (highlights), sizes, inseams, activities and each color with its own price and whether the site shows it available. No search filters: open a listing with get_lululemon_category to narrow by size, color, activity and more. ${MARKETS} Returns store, country, language, currency, query, corrected_query, sort, page, total, count, has_next_page, ${ITEM_FIELDS}, sorts, notes. Send items[].id to get_lululemon_product. ${PRICES} No matching products is an answer with total 0. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words to look for, as a shopper types them in the site's search box, e.g. belt bag."),
      country,
      language,
      sort,
      page,
    },
    post("search"),
  );

  server.tool(
    "get_lululemon_category",
    `One listing of ${SITE} by its id or link, such as women's leggings, men's clothes, bags or We Made Too Much: 40 items a page in the site's order or one of its sorts, the site's total for the whole listing, its refinements with counts (size, color, inseam, fit, collection, activity, fabric and more; each option's id is a listing of its own, this listing narrowed by that option, to send back as id) and breadcrumbs. Items carry the same fields as search_lululemon. ${MARKETS} Returns store, country, language, currency, id, name, sort, page, total, count, has_next_page, ${ITEM_FIELDS}, facets [{name, multi_select, options [{label, id, count, selected}]}], applied, breadcrumbs, sorts, notes. Send items[].id to get_lululemon_product. ${PRICES} A listing the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(8).max(300).optional()
        .describe("A listing id as get_lululemon_categories, facets[].options[].id or breadcrumbs[].id give it: the name and the id of a listing link, e.g. women-leggings/n1udsq. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://shop.lululemon.com/c/women-leggings/n1udsq; its market, sort and page are read from it."),
      country,
      language,
      sort,
      page,
    },
    post("category"),
  );

  server.tool(
    "get_lululemon_product",
    `One product of ${SITE} by its id or link: name, category, breadcrumbs, gender, length, the price asked now and the list price during a sale, every size x color (x length) with its own price, list price, final-sale flag and the site's own online availability (available, and low_stock with the site's own message such as "Only a few left"; no unit counts), a flag for a members' early-access price (that price is never returned), colors with their images, materials and care, the fabric, features and fit text of each style, the same product in other lengths, the rating summary with its distribution and fit rating, and the first reviews the page shows (rating, title, text, date, verified buyer, size bought, usual size and fit, lululemon's own reply; never reviewer names; no further review pages). ${MARKETS} Returns store, country, language, currency, requested, id, name, url, category, category_id, breadcrumbs, gender, length, price_min, price_max, list_price_min, list_price_max, on_sale, sold_out, highlights, rating {average, count, distribution, fit}, colors [{code, name, swatch, style_id, images, materials, care}], styles [{id, designed_for, fabric, features, fit}], other_lengths, sizes, size_count, available_skus, skus [{sku, style_id, color_code, color, size, inseam, price, list_price, on_sale, early_access_markdown, final_sale, available, low_stock, low_stock_message}], reviews {total, shown, items [{id, rating, title, text, date, verified_buyer, staff, syndicated, badges, fit, size_purchased, usual_size, likes, photo_count, response}]}, notes. ${PRICES} Not offered: store stock, reviews past the first ones shown. A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(6).max(16).optional()
        .describe("items[].id of search_lululemon or get_lululemon_category, or other_lengths[].id of an answer: the last part of a product link, e.g. i4goprzy85. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://shop.lululemon.com/p/align-pant-2/i4goprzy85; its market is read from it. Older links ending in /_/prod<number> are not read: open the product on the site and send its link."),
      country,
      language,
    },
    post("product"),
  );

  server.tool(
    "get_lululemon_categories",
    `The main menu of ${SITE}: its sections (new and featured, women, men, accessories, activity, We Made Too Much, gifts) with, under each, its featured links (group Featured) and its columns with their links; a node with listing true has the id to send to get_lululemon_category, other links are pages without a product grid and come with their url only. ${MARKETS} Returns store, country, language, currency, count, categories [{name, id, url, listing, children [{name, id, url, listing, group, children}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      country,
      language,
    },
    post("categories"),
  );
}
