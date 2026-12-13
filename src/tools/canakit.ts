import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/canakit.ts: CanaKit, CanaKit's own online store (Raspberry Pi kits and boards,
// Arduino, electronic kits and parts), www.canakit.com. Two tools, 1 credit each; no keyword search. category answers
// the whole category at once (the store shows no pages, sorts or filters), USD only, so country is left out there
// (the backend accepts us only and refuses ca on category). product takes url or slug (both is a 400) and country
// us (default, USD) or ca (CAD, the store's own Canadian prices); the backend also accepts aliases (usa, canada) that
// the enum here does not. A category link with a query, or a product link sent as category, is a 400. An unknown
// category or product is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post
// a defaulted field on every call.

const SITE =
  "CanaKit, CanaKit's own online store (Raspberry Pi kits and boards, Pi Pico, Pi 500, Arduino boards and kits, electronic kits, cables, breadboards, power supplies and other parts)";
const PRICES =
  "Prices are as shown on canakit.com, before tax and shipping. Savings are never computed.";
const TILE =
  "{slug, name, url, price, price_is_from, badge}";
const VARIANT = "{name, sku, slug, url, price, orderable, stock_label}";
const TIME = "Usually 1 to 5 s; allow 30 s.";
const SLOW = "Allow a client timeout of at least 30 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with CanaKit or Raspberry Pi.";

export function registerCanakitTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/canakit/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_canakit_category",
    `A category of ${SITE} by its path or link, such as raspberry-pi-5, raspberry-pi/pi-pico, raspberry-pi/pi-4-kits, raspberry-pi/pi-500, arduino/boards, arduino/arduino-kits, accessories/cables, accessories/breadboards or electronic-kits/color-organs: every product the category shows, in the store's own order, in one answer (the store shows no pages, sorting or filters for a category), each with its slug, name, page link, the price as shown (price_is_from true for a "From" price; price null where the tile shows none, most often a kit with several options) and the store's badge (e.g. BEST SELLER, NEW). A parent category (raspberry-pi, arduino, electronic-kits, accessories, or categories for the whole catalog) lists its subcategories instead of products: send subcategories[].category as category. Prices in USD only. There is no keyword search: start from a category. Returns store, country, currency, site, category, name, url, count, items [${TILE}], subcategories [{name, category, url}], breadcrumb [{name, category, url}], notes. Stock is not shown on a category: send items[].slug or items[].url to get_canakit_product for each option's price, orderable flag and the store's stock label. An unknown category is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(500)
        .describe("A category path as the store's links name it, e.g. raspberry-pi-5, raspberry-pi/pi-pico, raspberry-pi/pi-4-kits, raspberry-pi/pi-500, arduino/boards, arduino/arduino-kits, accessories/cables, accessories/breadboards or electronic-kits/color-organs (raspberry-pi, arduino, electronic-kits, accessories or categories list subcategories; subcategories[].category gives the paths below a category); or a CanaKit category link without a query, such as https://www.canakit.com/raspberry-pi-5."),
    },
    post("category"),
  );

  server.tool(
    "get_canakit_product",
    `One product of ${SITE} by its link or page name (slug): name, brand, SKU, the price as shown, the store's stock label (e.g. In Stock) where the page shows one, whether an order option is shown, every option the page lists (e.g. memory size or kit contents) with its SKU, price, orderable flag and the store's label where it shows one instead (e.g. Sold Out) and its own page where the store links one, the option selector linking sibling pages (e.g. Select Memory Size, the current one selected), bullet features, breadcrumb and the store's related item tiles. On a page with several options, price is that of the option listed at the top; each option's price is in variants. Prices in USD (country us, the default) or in CAD with country ca (the store's own Canadian prices, not a conversion). Returns store, country, currency, site, slug, name, url, brand, sku, price, stock_label, orderable, option_groups [{name, values [{name, slug, url, selected}]}], variants [${VARIANT}], features, breadcrumb [{name, category, url}], related [${TILE}], notes. ${PRICES} Stock units, was or sale prices, ratings, review texts, descriptions and images are not shown or not returned. An unknown product is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A CanaKit product link as items[].url gives it, e.g. https://www.canakit.com/raspberry-pi-5-8gb.html. Send url or slug."),
      slug: z.string().min(2).max(160).optional()
        .describe("The product page name as items[].slug, variants[].slug or option_groups[].values[].slug gives it (the link without https://www.canakit.com/ and .html), e.g. raspberry-pi-5-8gb or canakit-raspberry-pi-5-starter-kit-turbine-black. Send url or slug."),
      country: z.enum(["us", "ca"]).optional()
        .describe("us (the default, prices in USD) or ca (prices in CAD, as canakit.com shows them for Canada)."),
    },
    post("product"),
  );
}
