import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/asus.ts: ASUS's own online store (laptops, displays and desktops, handhelds,
// motherboards and components, networking, accessories), 5 markets (ASUS_COUNTRIES): us (USD), ca (CAD, English), gb
// (GBP), au (AUD), de (EUR, German store), each its own store, prices and text. 1 credit on every tool. category: 12
// items a page (ASUS_PAGE_SIZE), page 1 to 5 (ASUS_MAX_PAGE), sorts per market (ASUS_MARKET_SORTS; the first is the
// store's default): us / ca / au newest, price_asc, price_desc; gb in_stock only; de in_stock, price_asc, price_desc. Rules
// the backend enforces and zod here does not: a sort the market does not offer is a 400; sort and country aliases (uk =
// gb, price_low_to_high ...); category and subcategory are lowercase slugs (letters, digits, single hyphens), subcategory
// all = the whole category; product takes exactly one of url or slug, the url a product page of the store (items[].buy_url
// of category; an asus.com model page is refused), slug goes with country, and a country that disagrees with the link is
// a 400. A listing or product page the store does not have is a charged 404. Two backend time constants: TIME (product)
// and TIME_LISTING (category). No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["newest", "in_stock", "price_asc", "price_desc"] as const;

const SITE = "ASUS's own online store";
const MARKETS = "Markets: us (USD), ca (CAD), gb (GBP), au (AUD) and de (EUR, German store), each in its own currency.";
const PRICES =
  "Prices are as shown by ASUS: the price asked now and, when ASUS shows one, the higher regular price with the site's own discount wording. Savings are never computed.";
const NO_SEARCH = "Keyword search is not offered: browse with get_asus_category.";
const TIME = "Usually 3 to 12 s; allow 60 s.";
const TIME_LISTING = "Usually 12 to 40 s; allow 180 s.";
const SLOW = "Allow a client timeout of at least 180 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with ASUS or ROG.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb (uk is accepted), au or de: the store, in its own currency (de in German).");

export function registerAsusTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/asus/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_asus_category",
    `One page of a category of ${SITE} (laptops, displays and desktops, handhelds, motherboards and components, networking, accessories) or one of its subcategories: 12 items a page, pages 1 to 5, in the store's default order or by price, with the store's total and page count; each item with its name, part number, model link, store link (buy_url, null for an item without a single store page), price, regular price, the site's discount text, a starting-at flag, availability (in_stock, out_of_stock, pre_order or choose_options, the store's own button state) and button text, the card's New and Deal flags, size, colors, spec bullets and image, plus the category's subcategories with counts and the store's categories. Sorts per market: newest (the store's default), price_asc, price_desc in us, ca and au; in_stock (the store's In Stock order, its default) in gb and de, plus price_asc and price_desc in de; gb offers only its default. The store orders by its own price key, which can differ from the price shown. Some items appear twice, once per configuration (part_number differs). ${NO_SEARCH} ${MARKETS} Returns store, country, currency, category, category_name, subcategory, subcategory_name, sort, sorts, page, page_size, pages, total, count, items [{id, part_number, name, url, buy_url, price, regular_price, discount_text, starting_at, availability, button_text, new, deal, size, colors, specs, image}], subcategories [{slug, name, count}], categories [{slug, name}], notes. Send items[].buy_url to get_asus_product. ${PRICES} A category or subcategory the store does not list is a charged 404. ${TIME_LISTING} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(2).max(80)
        .describe("A store category slug as categories[].slug lists it: laptops, displays-desktops, mobile-handhelds, motherboards-components, networking-iot-servers or accessories in the US store."),
      subcategory: z.string().min(1).max(80).optional()
        .describe("A subcategory slug as subcategories[].slug lists it (e.g. for-gaming under laptops); all (the default) is the whole category."),
      sort: z.enum(SORTS).optional()
        .describe("The store's default when omitted (newest in us, ca and au; in_stock in gb and de), or price_asc / price_desc (not in gb)."),
      page: z.number().int().min(1).max(5).optional()
        .describe("Page of 12 items, 1 to 5 (default 1)."),
      country,
    },
    post("category"),
  );

  server.tool(
    "get_asus_product",
    `One product page of ${SITE} by its link (items[].buy_url of get_asus_category) or by slug with country: name, brand, SKU, price, regular price, a starting-at flag, availability (the store's own stock state: in_stock, out_of_stock, pre_order ...) and, for configurable products, the options (such as processor, memory, storage and color) and every configuration with its SKU, options, price, regular price and whether the store offers it now, plus images. A link that names a configuration (?config=) echoes its SKU as requested_sku and returns that configuration as selected_variant. ${MARKETS} Returns store, country, currency, url, requested_sku, id, sku, name, brand, price, regular_price, starting_at, availability, configurable, options [{code, name, values}], variants [{id, sku, options, price, regular_price, available}], images, selected_variant, notes. ${PRICES} A page the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A product page of the ASUS store: items[].buy_url of get_asus_category, e.g. https://eshop.asus.com/us/90nr0k11-m000y0-asus-tuf-gaming-f16-2026.html. The market is read from the link. Send url or slug."),
      slug: z.string().min(3).max(220).optional()
        .describe("Or the page name of a store product link without .html, e.g. 90nr0k11-m000y0-asus-tuf-gaming-f16-2026, with country."),
      country,
    },
    post("product"),
  );
}
