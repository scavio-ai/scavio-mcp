import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/lg.ts: LG (www.lg.com/us, LG's own US shop: TVs, monitors, laptops, home appliances,
// audio), the US shop only, USD, no country parameter. 1 credit on every tool. No keyword search: browse with
// get_lg_categories and get_lg_category. Rules the backend enforces and zod here does not: product and category take
// exactly one of path or url; a path is the part of a link after /us/ in lowercase words, digits, dots and dashes (a
// product path has two parts such as tvs/lg-oled48c6pua-oled-4k-tv, a listing path one part such as monitors; a bare SKU
// is refused); search, support, cart, account, promotions, collections and other service paths are refused; a url must be
// https on www.lg.com (or lg.com) under /us/ (other countries are refused) and its query is not applied. A listing shows
// its first 48 items (LG_PAGE_SIZE) with no page, sort or filter. A page LG does not have is a charged 404. Usually 2 to
// 11 s; allow 60 s (backend TIME). No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "LG's own US shop (lg.com/us: TVs, monitors, laptops, home appliances and audio)";
const MARKET = "Market: the US shop only, prices in USD; other countries are not offered.";
const PRICES =
  "Prices are as shown by LG in USD: price is what LG asks now (null where LG shows no price, e.g. a model it points to retailers for), msrp is LG's MSRP figure as its product data carries it and discount the amount and text LG shows next to a lower price. promotions are LG's own labels and offer texts and never change a price. Savings are never computed.";
const STOCK =
  "stock_status is LG's own stock code for its US shop (in_stock, out_of_stock, ...), shown without a ZIP code: LG says availability can vary by ZIP code. inventory_type, backorder and in_transit are LG's own flags.";
const NO_SEARCH = "Keyword search is not offered: browse with get_lg_categories and get_lg_category.";
const TIME = "Usually 2 to 11 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with LG Electronics.";

export function registerLgTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/lg/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_lg_product",
    `One product of ${SITE} by its path or link (not a bare SKU): name, SKU, UPC, the price asked now, MSRP and discount as shown, LG's own stock code with its backorder and in-transit flags, whether LG sells it itself or another seller on its site does (sold_by LG or marketplace_seller; no seller name), whether LG shows a price or points to retailers, the model's other sizes or colors with their own prices and in-stock flags, the add-on services LG offers with it by type (extended protection, installation, haul-away, TV setup and more) with their prices, the outlet price when shown, the products inside a package or set, rating and review count (no review texts), key features, specs and images. ${MARKET} Returns store, country, currency, requested, sku, name, short_name, brand, sold_by, upc, url, path, category, breadcrumbs, price, price_text, msrp, discount, price_shown, buy_online, retailers_only, stock_status, stock_message, inventory_type, backorder, in_transit, store_pickup, model_status, member_pricing, member_pricing_note, rewards_note, promotions, rating, review_count, variant, options [{sku, label, name, url, path, price, price_text, msrp, discount, in_stock, selected}], services [{type, title, subtitle, options [{name, price, price_text, msrp, discount, term_months, available, parts}]}], open_box, package_items [{sku, name, url, path, price, price_text, msrp, discount, rating, review_count, promotions}], key_features, specs [{group, items [{name, value}]}], images, notes. ${PRICES} ${STOCK} Member-only prices are never returned as a price. A page LG does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(3).max(300).optional()
        .describe("A product's path: the part of its link after /us/, two parts, as get_lg_category gives it (items[].path) or options[].path of an answer, e.g. tvs/lg-oled48c6pua-oled-4k-tv. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link of LG's US shop, e.g. https://www.lg.com/us/monitors/lg-39gx950b-b-gaming-monitor."),
    },
    post("product"),
  );

  server.tool(
    "get_lg_category",
    `One product listing of ${SITE} by its path or link, such as monitors, laptops, OLED TVs, refrigerators or washers: the listing's first 48 items in LG's own order with name, SKU, brand, price as shown, availability, condition and image, plus its sub-listings and breadcrumbs. LG gives no total and its listings take no page, sort or filter here; narrow down with subcategories. The listing carries no msrp or discount, and its availability can differ from the product page: get_lg_product has LG's own stock code. ${NO_SEARCH} ${MARKET} Returns store, country, currency, requested, id, name, count, items [{position, sku, name, brand, url, path, price, availability, condition, image}], subcategories [{name, path, url}], breadcrumbs, notes. Send items[].path to get_lg_product. Prices are as shown by LG in USD (null where LG shows no price). A path that is not a product listing (an offer or content page) is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A listing's path, one part, as get_lg_categories gives it (groups[].path, children[].path) or subcategories[].path of an answer, e.g. monitors, laptops, refrigerators, washers or oled-tvs. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link of LG's US shop, e.g. https://www.lg.com/us/refrigerators; its query (filters, sorts) is not applied."),
    },
    post("category"),
  );

  server.tool(
    "get_lg_categories",
    `LG's main product menu for ${SITE}: its sections (Appliances, TV & Audio, Monitors & Laptops, Smart Home), their groups with each group's own listing path, and every listing under them with the path to send to get_lg_category (group is the column title, such as Shop by Washer Type). Offer pages and links with filters are left out. ${NO_SEARCH} ${MARKET} Returns store, country, currency, count, categories [{name, groups [{name, path, url, children [{name, path, url, group}]}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("categories"),
  );
}
