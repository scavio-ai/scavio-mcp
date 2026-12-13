import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/overstock.ts: Overstock (overstock.com), the online furniture, rugs and home store.
// One market, the United States in USD: there is no country param. Two tools, 1 credit each. category: exactly one of
// url or path (/c/<name>?t=<number>), page 1 only (up to 69 items in the site's order), so page is left out here; no
// keyword search, no sort. product: url only. Rules the backend enforces and zod here does not: the category path
// pattern and its t number, the product link pattern, the link host. An unknown item or a link without an item list is
// a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SITE = "Overstock (overstock.com), the online furniture, rugs and home store";
const MARKET = "One market: the United States, prices in USD.";
const PRICES =
  "Prices are as shown on Overstock: the price and, where the page prints one, the struck-through reference price with its type (e.g. MSRP) and the saving and percent exactly as printed; null where the page shows none. Savings are never computed.";
const TIME = "Usually 3 to 12 s; allow 60 s.";
const SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Overstock.";

export function registerOverstockTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/overstock/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_overstock_category",
    `The first page of one ${SITE} category (rugs, lighting, sofas, outdoor furniture ...) by its link or path: up to 69 items in the site's Best Selling order, each with its product id, item id, name, link, price as shown, rating, review count and image, plus the category name and the page count the site states. Only the first page of a category is returned: later pages, sorting and keyword search are not offered. ${MARKET} Returns store, country, currency, site, category, url, page, per_page, pages, sort, count, items [{product_id, item_id, name, url, price, rating, review_count, image}], notes. url is null on a tile without a link. Send items[].url to get_overstock_product for the reference price, options with units available and the specifications. A link without an item list is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("An Overstock category link (/c/<name>?t=<number>), as the site's menus and a product's categories[].url give it, e.g. https://www.overstock.com/c/rugs?t=17602. Send url or path."),
      path: z.string().min(4).max(400).optional()
        .describe("The category link's path with its t number, e.g. /c/lighting?t=31087. Send path or url."),
    },
    post("category"),
  );

  server.tool(
    "get_overstock_product",
    `One item of ${SITE} by link: name, brand, sku, the price as shown, the reference price (e.g. MSRP) with the saving as printed, the sale flag, availability, rating and review count (null and 0 on an item not yet reviewed), every option (size, colour, set) with its own price, reference price, status and units available as the site gives them with the low-stock flag, the specifications, the category path and the images. ${MARKET} Returns store, country, currency, site, product_id, name, url, brand, sku, price, reference_price {price, type, savings, savings_percent}, on_sale, availability, in_stock, rating, review_count, variations [{variation_id, sku, option, price, reference_price, on_sale, status, units_available, low_stock_warning}], specifications [{name, values}], categories [{name, url}], image, images, notes. A categories[].url can be sent to get_overstock_category. Review texts are not returned. An unknown item is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000)
        .describe("An Overstock product link as items[].url gives it (/<department>/<name>/<number>/product.html), e.g. https://www.overstock.com/Home-Garden/Alexander-Home-Charlotte-Modern-Ombre-Area-Rug/33416090/product.html."),
    },
    post("product"),
  );
}
