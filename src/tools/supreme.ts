import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/supreme.ts: Supreme's online stores (us, eu, uk, jp) and Supreme's own shops. 1 credit
// per call on every tool and market. There is no search endpoint: catalog returns the store's current list and keyword
// filters that one answer. Rules the backend enforces and zod here does not: product takes handle or url, not both, and
// market must match the link. A closed store or a waiting page is an uncharged 503. Usually 1 to 6 s, sometimes about
// 25 s; allow 120 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const MARKETS =
  "us (USD), eu (EUR, prices and availability as shown in Germany), uk (GBP) and jp (JPY, product names and most text in English); each is that store's own items, prices and availability";
const NO_SEARCH = "The site has no search: start with get_supreme_catalog, then get_supreme_product.";
const SNAPSHOT = "The answer is a snapshot of the page at that moment.";
const PRICES =
  "Prices are as shown by Supreme in the store's currency; was_price is the store's own earlier price, null when the store gives none.";
const STOCK = "available and sold_out are the store's own flags; there are no unit counts.";
const ITEM = "handle, name, color, style, category, url, price, was_price, on_sale, is_new, sold_out";
const LATER =
  "When Supreme has closed the online store or shows a waiting page, the answer is an uncharged 503: try again later, not at once.";
const TIME = "Usually 1 to 6 s, sometimes about 25 s; allow a client timeout of 120 s.";

const CATEGORIES = [
  "all", "new", "sale", "jackets", "shirts", "tops-sweaters", "sweatshirts", "pants", "shorts", "t-shirts", "hats", "bags",
  "accessories", "shoes", "skate",
] as const;

export function registerSupremeTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/supreme/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_supreme_catalog",
    `What one of Supreme's online stores (supreme.com) lists at the moment, whole or one category: each item with its price, the store's new and sold-out flags, and which sizes are available. Each color is its own item; colors of one design share style. ${NO_SEARCH} keyword only filters this one list. The whole list is long (about 190 to 250 items) and there are no pages: send category, keyword or limit for a shorter answer. ${SNAPSHOT} Markets: ${MARKETS}. Returns store, market, language, currency, category, keyword, url, catalog_total (everything the store lists), total (the matches), count, items [{${ITEM}, image, sizes [{size, available}]}], categories [{category, count}], notes. ${PRICES} ${STOCK} Some categories, e.g. sale, shorts or t-shirts, can be empty: that is a charged empty list. ${LATER} ${TIME} ${ONE}`,
    {
      market: z.enum(["us", "eu", "uk", "jp"]).optional()
        .describe("The online store: us (default, USD), eu (EUR, as shown in Germany), uk (GBP) or jp (JPY)."),
      category: z.enum(CATEGORIES).optional().describe("One category of the store's menu (default all)."),
      keyword: z.string().min(1).max(100).optional()
        .describe("Keeps the items of this one list that match every word, e.g. box logo. Each word must start a word of the name, color, style code or category. A filter, not a site search."),
      limit: z.number().int().min(1).max(500).optional().describe("The most items to return, 1-500 (default: every match)."),
    },
    post("catalog"),
  );

  server.tool(
    "get_supreme_product",
    `One item of Supreme's online store (supreme.com), in one color, by its handle or link: price, description, images, and every size with its availability, price, SKU and barcode. Send handle or url, not both. ${NO_SEARCH} Handles differ per market, and other colors are separate items of get_supreme_catalog with the same style. Not included: unit counts, shop stock, reviews, price history. ${SNAPSHOT} Markets: ${MARKETS}. Returns store, market, language, currency, ${ITEM}, description, sizes [{size, available, price, was_price, sku, barcode}], images, notes. ${PRICES} ${STOCK} An item that is gone is a charged 404. ${LATER} ${TIME} ${ONE}`,
    {
      handle: z.string().min(2).max(100).optional()
        .describe("items[].handle of get_supreme_catalog, from the same market, e.g. zwliej0szfmljotq. Send handle or url."),
      url: z.string().min(10).max(500).optional()
        .describe("Or a product link: items[].url of get_supreme_catalog, e.g. https://us.supreme.com/products/zwliej0szfmljotq. The link's store picks the market."),
      market: z.enum(["us", "eu", "uk", "jp"]).optional()
        .describe("The store of the handle: us (default), eu, uk or jp. Not needed with url; when sent, it must be the link's store."),
    },
    post("product"),
  );

  server.tool(
    "get_supreme_stores",
    `Supreme's own shops worldwide, as the site lists them, with address, position, phone and hours. Product stock in a shop is not available. Returns store, city, total, count, stores [{store_id, name, address, latitude, longitude, phone, hours}], notes. ${TIME} ${ONE}`,
    {
      city: z.string().min(1).max(60).optional().describe("Part of the shop name or address, e.g. Seoul. Default: every shop."),
    },
    post("stores"),
  );
}
