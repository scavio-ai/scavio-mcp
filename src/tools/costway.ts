import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/costway.ts: Costway, the online home, furniture, appliance and outdoor store, on its
// two English sites (COSTWAY_COUNTRIES): us (costway.com, USD, the default) and ca (costway.ca, CAD), each with its own
// prices and listings. Two tools, 1 credit each. search: 48 items a page on costway.com, 36 on costway.ca, page 1 to 200
// (COSTWAY_MAX_PAGE), sorts COSTWAY_SORTS (relevance = the site's own order, the default); no filters, no result count.
// product: exactly one of url or path (<name>.html). Rules the backend enforces and zod here does not: country and sort
// aliases (usa, canada, best_selling ...); the page-name pattern and reserved names; the link host; a link's site
// agreeing with country. A page past the last or an unknown item is a charged 404. One backend time constant: TIME. No
// zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc", "rating", "best_sellers"] as const;

const SITE = "Costway, the online home, furniture, appliance and outdoor store";
const MARKETS =
  "Sites: us (costway.com, USD, the default) and ca (costway.ca, CAD), each with its own prices and listings (never a conversion). A link sets the site by itself.";
const PRICES =
  'Prices are as shown on Costway in the site\'s currency: compare_price is the second figure the site prints next to the price (labelled "Comp. Value" on costway.com, compare_label gives the label; unlabelled on costway.ca) and save_text the saving line exactly as printed; null where the site prints none. Savings are never computed.';
const ITEM =
  "{name, url, price, compare_price, compare_label, save_text, tags, offer_text, limited_time_offer, stock_label, sold_recently, free_shipping, two_day_delivery, colors_shown, sizes_label, review_count}";
const TIME = "Usually 2 to 9 s; allow 45 s.";
const SLOW = "Allow a client timeout of at least 45 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Costway.";

const country = z.string().min(2).max(30).optional()
  .describe("The site: us (costway.com, USD, the default) or ca (costway.ca, CAD). A link sets it by itself; leave it out then, or send the same one.");

export function registerCostwayTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/costway/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_costway",
    `One page of ${SITE} search results for keywords (sofa, office chair, mini fridge, patio set): every item the results page lists with its name, link, price, the compare figure and saving line where the card prints them, its tags (e.g. Clearance, New Arrivals, Bestseller), the offer line, the stock line as shown (e.g. Only 2 left in stock - order soon), the "sold recently" line, free shipping and 2-Day Delivery flags, the colour swatch count, the size line and the review count. Sorted by relevance (the site's own order, the default), price, rating or best sellers. ${MARKETS} Returns store, country, currency, site, query, url, page, per_page, sort, pages, count, has_next_page, items [${ITEM}], notes. Up to 48 items a page on costway.com and 36 on costway.ca, at most 200 pages; pages is the last page number the site's pagination shows (the site prints no result count). The site's filters are not offered. A search that matches nothing is an empty answer (charged); a page past the last is a charged 404. Send items[].url to get_costway_product for the rating, options, specifications, shipping and return terms. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box: a kind of item, a room, a material or a product name, e.g. office chair."),
      country,
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, 1 (default) to 200; 48 items a page on costway.com, 36 on costway.ca."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (the site's own order, the default), price_asc, price_desc, rating or best_sellers."),
    },
    post("search"),
  );

  server.tool(
    "get_costway_product",
    `One item of ${SITE} by link or page name: name, SKU, item number, brand, the price, compare figure and saving line as shown, the sale label (e.g. Clearance), the limited time offer flag, the coupon line with its code, availability, rating and review count, shipping terms (free shipping, destination country, handling and transit days) and return terms (return window, free returns, return by mail), the option selectors (e.g. Color) with the selected value and the values offered, the Specifications table (dimensions, materials, weight capacity, package contents), the category path and the main image. ${MARKETS} Returns store, country, currency, site, name, url, sku, item_no, brand, price, compare_price, compare_label, save_text, sale_label, limited_time_offer, coupon {text, code}, availability, rating, review_count, shipping {free, ships_to, handling_days {min, max}, transit_days {min, max}}, returns {days, free, by_mail}, options [{name, selected, values [{label, selected, available}]}], specifications [{name, value}], categories [{name, url}], image, notes. availability is the item's status as the page gives it (InStock, OutOfStock ...); rating and review_count are the page's own review block (null and 0 on an item not yet reviewed). Each option value is its own item on the site. Review texts and the long description are not returned. An unknown item is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Costway product link as items[].url gives it, e.g. https://www.costway.com/criss-cross-home-office-chair-with-airbag-lumbar-support.html (costway.com or costway.ca; the link sets the site). Send url or path."),
      path: z.string().min(1).max(400).optional()
        .describe("The product link's page name, e.g. criss-cross-home-office-chair-with-airbag-lumbar-support.html, with country for the site. Send path or url."),
      country,
    },
    post("product"),
  );
}
