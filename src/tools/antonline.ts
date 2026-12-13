import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/antonline.ts: ANTOnline (www.antonline.com), a US online electronics store
// (graphics cards, consoles, computers, monitors, networking), USD only. Two tools, 1 credit each. search: one of
// query, category or url (exactly one; the backend refuses none or several), optional brand and up to 6 filter values
// (AO_MAX_FILTERS) from facets[].values[].value, page 1 to 100 (AO_MAX_PAGE), per_page AO_PER_PAGE (20 default),
// sorts AO_SORTS (relevance = default). Rules the backend enforces and zod here does not: query at most 8 words;
// sort aliases; a listing link without ?parameters (page, sort and per_page are fields); a product link sent to search
// is a 400; product takes url, or product_id WITH brand (both forms at once is a 400). country is us only, so it is
// left out here. A page past the last, an unknown category or link, or an unknown product is a charged 404. Two
// backend time constants: TIME (search) and PRODUCT_TIME (product). No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc"] as const;

const SITE = "ANTOnline, a US online electronics store (graphics cards, consoles, computers, monitors, networking, audio and more)";
const MARKET = "ANTOnline (www.antonline.com), prices in USD; no other country.";
const PRICES =
  "Prices are in USD as shown on ANTOnline, before tax and shipping: price is the price shown, msrp the struck MSRP and save_amount the \"Save\" amount where the store prints them (else null). Savings are never computed. An item the store shows without a price has every price field null.";
const ITEM = "{product_id, name, brand, url, image, price, msrp, save_amount, available, availability_label, highlights, badges}";
const TIME = "Usually 3 to 35 s; allow 180 s.";
const SLOW = "Allow a client timeout of at least 180 s.";
const PRODUCT_TIME = "Usually 3 to 10 s; allow 60 s.";
const PRODUCT_SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with ANTOnline.";

export function registerAntonlineTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/antonline/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_antonline",
    `One page of ${SITE} products for keywords, a category path or a listing link, in the store's own order or sorted by price, optionally narrowed by brand and the store's own filters (product type, processor, operating system, category and more), with the store's total, page count, the filter panel, subcategories and breadcrumb. Each product with its id, name, brand, link, image, price, MSRP and "Save" amount as shown, availability, bullet points and badges. The store sends some keywords on to one of its own pages, and the answer says what came back: page_type is results (a listing with total, sort and pages), landing_page (a curated store page: its products, with no total, sort or further pages), product (the keywords opened one product page; items holds that product) or no_results; name, url and redirected say where the listing landed. ${MARKET} Returns store, country, currency, site, query, category, brand, filters, page_type, name, url, redirected, page, pages, per_page, sort, total, count, has_next_page, items [${ITEM}], facets [{name, param, values [{name, value, count, url}]}], subcategories [{name, url}], breadcrumb [{name, url}], notes. Send a Brand value as brand and any other facets[].values[].value in filters, or send a facets[].values[].url, subcategories[].url or breadcrumb[].url as url. Send items[].url, or items[].product_id with items[].brand, to get_antonline_product for MPN, GTIN, UPC, the spec table, stock and shipping labels and the order limit. A page past the last, or an unknown category or link, is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords as typed in the store's search box, up to 8 words, e.g. rtx 5070, nintendo switch 2, laptop or 27 inch monitor. Send exactly one of query, category or url."),
      category: z.string().min(1).max(400).optional()
        .describe("A category path as the store's links name it, e.g. Computers/Computer_Displays/Monitors, Computers/Computer_Systems/Notebooks, Electronics/Gaming_Devices or Audio_Electronics/Headphones+Earphones. Send exactly one of query, category or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("An ANTOnline listing link without ?parameters, as facets[].values[].url, subcategories[].url or breadcrumb[].url give it, e.g. https://www.antonline.com/rtx/5070/Computer_Systems. Use page, sort and per_page for paging and order. Product links go to get_antonline_product. Send exactly one of query, category or url."),
      brand: z.string().min(1).max(60).optional()
        .describe("A brand as the Brand filter's facets[].values[].value gives it, e.g. Lenovo, Asus or Tripp_Lite."),
      filters: z.array(z.string().min(1).max(160)).max(6).optional()
        .describe("Up to 6 filter values as facets[].values[].value gives them (every filter except Brand), e.g. Product Type=Notebook, Operating System=Windows 11 Pro or a category value such as Computer Systems. Several filters narrow the list together."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page number, 1 (default) to 100. pages in the answer is the page count; a landing page has no further pages."),
      per_page: z.union([z.literal(20), z.literal(40), z.literal(60), z.literal(80)]).optional()
        .describe("Products a page: 20 (default), 40, 60 or 80."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, the store's own order), price_asc or price_desc."),
    },
    post("search"),
  );

  server.tool(
    "get_antonline_product",
    `One product of ${SITE} by its link, or by its inventory id with its brand: name and full name, brand, MPN, GTIN and UPC, condition, availability, price, MSRP and "Save" amount as shown, the date the page gives its price, the stock and shipping labels shown, the most one order can hold and the store's purchase limit line as shown, badges, bullet highlights, the spec table by group, images and the category path. ${MARKET} Returns store, country, currency, site, product_id, name, full_name, brand, mpn, gtin, upc, url, condition, availability, available, availability_label, stock_label, shipping_label, price, msrp, save_amount, price_valid_until, max_order_quantity, purchase_limit, badges, highlights, specs [{group, name, value}], images, breadcrumb [{name, url}], notes. available is true where the page offers the item to order; availability_label holds the store's label otherwise (e.g. Not Available), and an item the store shows as not available has no price fields. Highlights can include the store's own offer lines. Ratings and reviews are not shown on ANTOnline product pages. An unknown product is a charged 404. ${PRICES} ${PRODUCT_TIME} ${PRODUCT_SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("An ANTOnline product link as items[].url gives it, e.g. https://www.antonline.com/HP/Computers/Computer_Systems/Notebooks/1578372. Send url, or product_id with brand."),
      product_id: z.string().min(5).max(12).optional()
        .describe("The store's inventory id as items[].product_id gives it, e.g. 1578372 (the number at the end of a product link). Requires brand."),
      brand: z.string().min(1).max(60).optional()
        .describe("The brand the store files the product under, as items[].brand gives it (e.g. HP, Asus or Nintendo; the first part of the product link). Required with product_id, not sent with url."),
    },
    post("product"),
  );
}
