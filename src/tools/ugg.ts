import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ugg.ts: UGG's US shop (ugg.com: boots, slippers, sandals, clothing), USD. 2 credits on
// every tool. search and category: 36 items a page (UGG_PAGE_SIZE), page 1 to 50 (UGG_MAX_PAGE), sorts recommended
// (default, the site's own order), price_asc, price_desc, top_rated (UGG_SORTS). Rules the backend enforces and zod here
// does not: country must be us (other values are a 400); sort aliases (featured, relevance, rating ...); query must hold a
// letter or a digit; category takes exactly one of id or url, id is the first part of a listing link (lowercase letters,
// digits and hyphens), the url a listing link on www.ugg.com (other UGG shops refused; its srule sort is kept when no sort
// is sent); product takes exactly one of id or url, id is digits with an optional letter suffix (1171390, 5379B), the url a
// product link on www.ugg.com (its dwvar color selection is kept when no color is sent); color is a color code (2 to 8
// letters or digits). A listing or product the shop does not have is a charged 404. TIME = the backend's TIME const.
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "price_asc", "price_desc", "top_rated"] as const;

const SITE = "UGG's own US shop (ugg.com: boots, slippers, sandals, clothing)";
const MARKET = "One shop: the US (prices in USD); country accepts only us.";
const PRICES =
  "Prices are as shown by UGG in USD: price is the price it shows now and list_price the higher price it shows struck through during a sale (null when it shows one price), with discount_text its own label (e.g. 31% off). A tile that shows a price range gives its lowest price in price and its highest in price_max. Savings are never computed.";
const BADGE =
  "badge is the site's own label as shown (e.g. best seller, new markdown); member_exclusive flags an item as a UGG Rewards member exclusive, and its price is the public price the shop shows.";
const ROW = "{id, variant_id, name, group, url, color, price, price_max, list_price, discount_text, currency, badge, member_exclusive, color_count, colors [{code, name}], image}";
const LISTING_OUT = `sort, page, page_size, pages, total, count, redirect, items [${ROW}], sorts, notes`;
const TIME = "Usually 5 to 15 s; allow 60 s.";
const CREDITS = "2 credits per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with UGG or Deckers.";

const country = z.string().min(2).max(10).optional()
  .describe("us, the only shop served (default). Any other value is refused.");
const listing = {
  sort: z.enum(SORTS).optional()
    .describe("recommended (default, the site's own order), price_asc, price_desc or top_rated."),
  page: z.number().int().min(1).max(50).optional()
    .describe("Page of 36 items, 1 to 50 (default 1)."),
  country,
};

export function registerUggTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ugg/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_ugg",
    `What the search of ${SITE} finds for the words typed: 36 items a page in the site's order or sorted by price or rating, with the site's total. Each item has its name, group (Women's, Men's, Kids'), price or price range, the struck-through price and the site's discount label during a sale, the site's badge, the member-exclusive flag, the color the tile shows and the colors it offers, and an image. Some keywords lead straight to one product: redirect {type, id, url} then names it and no rows are returned (send redirect.id to get_ugg_product); a keyword that leads to a listing returns that listing's rows with redirect naming it. ${MARKET} Returns store, country, currency, query, ${LISTING_OUT}. Send items[].id (and items[].color as color) to get_ugg_product. ${PRICES} ${BADGE} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Keywords, as typed in the shop's search box, e.g. classic mini or slippers."),
      ...listing,
    },
    post("search"),
  );

  server.tool(
    "get_ugg_category",
    `One listing of ${SITE} by its id or link, such as women's slippers, men's sale or kids' boots: 36 tiles a page, one per color of a style (a style can show more than once, same id in another color), in the site's order or sorted by price or rating, with the site's total and the listing's name; the same item fields as search_ugg. ${MARKET} Returns store, country, currency, id, requested, name, url, ${LISTING_OUT}. Send items[].id (and items[].color as color) to get_ugg_product. ${PRICES} ${BADGE} A listing the shop does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(2).max(80).optional()
        .describe("A category id: the first part of a listing link, e.g. women-slippers for https://www.ugg.com/women-slippers/. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on www.ugg.com (the US shop), e.g. https://www.ugg.com/men-markdowns/; its sort is kept when sort is not sent."),
      ...listing,
    },
    post("category"),
  );

  server.tool(
    "get_ugg_product",
    `One product of ${SITE} by its id or link, in one color: name, group, price, the struck-through price and the site's discount label during a sale, availability, the site's badge and member-exclusive flag, the colors with their availability, every size of that color with its status as UGG shows it (in_stock, selling_fast, backorder with the site's estimated shipping text in message, out_of_stock; no unit counts), the widths the site offers, description, features, details, fit note, item number and images. Send color (a code from colors) to read another color. An old id that UGG answers with its replacement product says so in notes. ${MARKET} Returns store, country, currency, requested, requested_color, id, name, full_name, gender, department, url, price, list_price, discount_text, availability, badge, member_exclusive, color {code, name}, colors [{code, name, available}], size_label, sizes [{size, status, message}], available_sizes, width, widths, description, features, details, fit, item_no, images, notes. ${PRICES} ${BADGE} Not offered: ratings, reviews, store stock, stores. A product the shop does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(3).max(20).optional()
        .describe("UGG's product id: items[].id of search_ugg or get_ugg_category, or the number before .html in a product link, e.g. 1101110. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on www.ugg.com, e.g. https://www.ugg.com/women-slippers/elea-slip-on/1171390.html; its color selection is kept when color is not sent."),
      color: z.string().min(2).max(12).optional()
        .describe("A color code: colors[].code of a product answer or items[].color of a listing, e.g. BLK. Default: the color the page shows first."),
      country,
    },
    post("product"),
  );
}
