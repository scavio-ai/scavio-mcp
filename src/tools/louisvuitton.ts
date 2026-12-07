import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/louisvuitton.ts: Louis Vuitton's online store (louisvuitton.com). 2 credits per call
// on every tool and market. There is no search endpoint: the path is categories -> category -> product. Markets on those
// three: us, fr, jp; stores: US only. Rules the backend enforces and zod here does not: category and product take a full
// link on an offered storefront (a product link ends in the SKU; filtered and search links are refused), and country must
// match the link. Every tool usually takes 3 to 15 s; allow 120 s. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const TWO = "2 credits. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Louis Vuitton's online store (louisvuitton.com)";
const MARKETS =
  "us (USD, English), fr (EUR, French) and jp (JPY, Japanese); each is that storefront's own products, prices and text";
const NO_SEARCH =
  "Keyword search is not available: start with get_louisvuitton_categories, then get_louisvuitton_category, then get_louisvuitton_product.";
const PRICES =
  "Prices are as shown by Louis Vuitton in the storefront's currency; price_from marks a starting price, and price_on_request marks an item whose price the site does not show (all its prices are null).";
const PRICE_FIELDS = "price, price_text, price_from, price_on_request";
const LINK = "Send the link as listed: the site answers only current links, and an outdated one can give an uncharged 502.";
const TIME = "Usually 3 to 15 s; allow a client timeout of 120 s.";

const sameCountry = z.enum(["us", "fr", "jp"]).optional()
  .describe("Not needed: the link's storefront picks the country. When sent, it must be the same.");

export function registerLouisvuittonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/louisvuitton/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_louisvuitton_categories",
    `Start here to find Louis Vuitton products: the product categories in the menu of ${SITE}, named in the storefront's language, each with the link to send to get_louisvuitton_category as url. ${NO_SEARCH} Markets: ${MARKETS}. Returns store, country, language, currency, count, categories [{name, parents, url}], notes. ${TIME} ${TWO}`,
    {
      country: z.enum(["us", "fr", "jp"]).optional()
        .describe("The storefront: us (default, USD, English), fr (EUR, French) or jp (JPY, Japanese). Other Louis Vuitton storefronts are not offered."),
    },
    post("categories"),
  );

  server.tool(
    "get_louisvuitton_category",
    `One category of ${SITE} by its link: up to 24 items a page with price, the site's total and buy_online, the site's own flag that the item can be bought online at the moment (no unit counts). ${NO_SEARCH} Sorts and filters are not available either. Some categories (e.g. watches) are shown by the site in sections: those answer the first items of each section, up to 4 sections a page, with total null and total_pages given. Markets: ${MARKETS}. Returns store, country, language, currency, category_name, url, page, page_size, total, total_pages, has_more, count, items [{sku, product_id, name, url, ${PRICE_FIELDS}, buy_online, tag, material, variants [{sku, name, url}]}], sections [{title, total, skus}], notes. ${PRICES} ${LINK} A category the storefront does not have is a charged 404. ${TIME} ${TWO}`,
    {
      url: z.string().min(20).max(1500)
        .describe("A category link: categories[].url of get_louisvuitton_categories or of get_louisvuitton_product, e.g. https://us.louisvuitton.com/eng-us/women/handbags/all-handbags/_/N-tfr7qdp. Filtered and search links are refused. Required."),
      page: z.number().int().min(1).max(100).optional().describe("Page, 1-100, up to 24 items a page (default 1)."),
      country: sameCountry,
    },
    post("category"),
  );

  server.tool(
    "get_louisvuitton_product",
    `One product of ${SITE} by its link: price, color, material, size, dimensions (length x height x width), details, its categories, and its other colors and sizes with their prices. The same design in other materials or models is listed with its link and a null price. sold_online is the site's flag that it sells the item online, not stock: it can stay true while the item is out of stock. Not included: unit counts, store stock, reviews, images, price history. ${NO_SEARCH} Markets: ${MARKETS}. Returns store, country, language, currency, sku, product_id, name, url, ${PRICE_FIELDS}, sold_online, sold_by_client_services, back_order, tag, color, material, size, dimensions, details, personalizable, categories [{path, url}], variants [{sku, differs_by, name, color, material, size, ${PRICE_FIELDS}, sold_online, url}], skus (every SKU the site groups with this one), notes. ${PRICES} ${LINK} A product that is gone is a charged 404. ${TIME} ${TWO}`,
    {
      url: z.string().min(20).max(1500)
        .describe("A product link ending in the SKU: items[].url of get_louisvuitton_category or variants[].url of get_louisvuitton_product, e.g. https://us.louisvuitton.com/eng-us/products/high-rise-monogram-nvprod4690067v/M46784. A SKU alone does not work. Required."),
      country: sameCountry,
    },
    post("product"),
  );

  server.tool(
    "get_louisvuitton_stores",
    `The US stores in Louis Vuitton's own store locator, by state or city, with address, phone, hours, departments and the pickup flag (the store hands out online orders). US only. Product stock in a store is not available, and a closed store can stay listed with "(CLOSED)" in its name. Returns store, country, state, city, total, count, stores [{store_id, name, url, street, city, state, postal_code, latitude, longitude, phone, hours [{day, hours}], closing_days, pickup, flagship, departments}], states [{state, count}], notes. ${TIME} ${TWO}`,
    {
      state: z.string().length(2).optional().describe("A two-letter US state code, e.g. NY. Default: every state."),
      city: z.string().min(1).max(60).optional().describe("Part of the city or store name, e.g. New York."),
    },
    post("stores"),
  );
}
