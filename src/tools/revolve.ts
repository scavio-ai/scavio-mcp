import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/revolve.ts: Revolve's own US shop (revolve.com: women's and men's clothing, dresses,
// shoes, bags, designer brands, sale), USD. 2 credits on every tool. search and category: 50 rows a page (RV_PAGE_SIZE),
// page 1 to 200 (RV_MAX_PAGE), sorts featured (default), newest, newest_markdowns (sale listings), popular, price_desc,
// price_asc, designer (RV_SORTS); a sort a listing does not offer answers in the site's order with a note. Rules the
// backend enforces and zod here does not: country must be us (other values are a 400); sort aliases (default, new,
// price_low_to_high ...); query must hold a letter or a digit; category takes exactly one of url or path, a listing whose
// path ends in /br/ and a six-character id (on www.revolve.com); product takes exactly one of id or url, id is a style
// number such as LFUO-WD76, the url a product link (/dp/<style number>/). A listing or product Revolve does not have is a
// charged 404; a listing that cannot be read is an unbilled 502 (NO_ROWS in backend/src/services/revolve.ts).
// TIME = the backend's TIME const. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SEARCH_SORTS = ["featured", "newest", "popular", "price_asc", "price_desc", "designer"] as const;
const CATEGORY_SORTS = ["featured", "newest", "newest_markdowns", "popular", "price_asc", "price_desc", "designer"] as const;

const SITE = "Revolve's own US shop (revolve.com: women's and men's clothing, dresses, shoes, bags, designer brands, sale)";
const MARKET = "One shop: the US (prices in USD); country accepts only us.";
const PRICES =
  "Prices are as shown by Revolve in USD: price is the price it shows now and was_price the earlier price it shows struck through during a sale (null otherwise); price_text and was_price_text are its own text. Savings are never computed.";
const ROW = "{id, name, brand, department, url, image, price, price_text, was_price, was_price_text, color, category, sizes_in_stock, preorder_only, colors [{id, name}]}";
const LISTING_OUT = `sort, sort_requested, page, page_size, total, total_pages, count, has_more, items [${ROW}], sorts, notes`;
const ROW_NOTE =
  "id is Revolve's style number; colors are the style's other colors, each by its own style number. sizes_in_stock are the sizes the page lists in stock, when the page shows them (the first 25 rows of page 1; null elsewhere); preorder_only flags a pre-order-only item. sorts lists the sorts the listing offers: a sort it does not offer answers in the site's order and says so in notes.";
const TIME = "Usually 5 to 25 s; allow 60 s.";
const CREDITS = "2 credits per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Revolve or Revolve Group.";
const NO_ROWS = "This Revolve listing cannot be read here (not charged). Use search, a designer page or a sale page instead.";

const country = z.string().min(2).max(10).optional()
  .describe("us, the only shop served (default). Any other value is refused.");
const page = z.number().int().min(1).max(200).optional()
  .describe("Page of 50 rows, 1 to 200 (default 1).");

export function registerRevolveTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/revolve/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_revolve",
    `What the search of ${SITE} finds for the words typed: 50 products a page in the site's order or another sort, with the site's total and page count. Each row has the style number, name, brand, department, price and the earlier price during a sale, color, category, the style's other colors, the pre-order-only flag, image and the sizes in stock when the page shows them. ${MARKET} Returns store, country, currency, query, ${LISTING_OUT}. ${ROW_NOTE} Send items[].id to get_revolve_product. ${PRICES} No results is a charged empty answer. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Keywords, as typed in the shop's search box, e.g. maxi dress."),
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("featured (default, the site's own order), newest, popular, price_asc, price_desc or designer."),
      page,
      country,
    },
    post("search"),
  );

  server.tool(
    "get_revolve_category",
    `One listing of ${SITE} by its link or path: works on designer pages, sale pages and top-level listings (clothing, dresses, sale). 50 products a page in the site's order or another sort, with the listing's title, the site's total and page count; the same row fields as search_revolve. Sale listings add the newest_markdowns sort. ${MARKET} Returns store, country, currency, requested, path, url, title, ${LISTING_OUT}. ${ROW_NOTE} Send items[].id to get_revolve_product. ${PRICES} Some sub-listings answer an unbilled 502: "${NO_ROWS}" A listing Revolve does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Revolve listing link (a category, designer or sale page; its path ends in /br/ and a six-character id), e.g. https://www.revolve.com/sale/all-sale-items/br/54cc7b/. Send url or path, not both."),
      path: z.string().min(8).max(300).optional()
        .describe("Or the same listing as a path, e.g. dresses/br/a8e981 or sale/all-sale-items/br/54cc7b."),
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("featured (default, the site's own order), newest, newest_markdowns (sale listings), popular, price_asc, price_desc or designer."),
      page,
      country,
    },
    post("category"),
  );

  server.tool(
    "get_revolve_product",
    `One product of ${SITE} by its style number or link: name, brand, department, category, the price shown now and the earlier price during a sale, in-stock, pre-order-only and final-sale flags, the estimated delivery text the site shows, the color and the style's other colors, every size with its own price and earlier price and the site's sold-out, last-one, pre-order and final-sale flags, the details list, the size the model wears, product measurements and images. ${MARKET} Returns store, country, currency, requested, product {id, name, title, brand, department, category, url, currency, price, price_text, was_price, was_price_text, in_stock, preorder_only, final_sale, estimated_delivery, color, colors [{id, name, selected, url}], size_count, available_sizes, sizes [{size, label, sold_out, last_one, preorder, final_sale, price, price_text, was_price, was_price_text}], details, model_size, product_measurements, images}, notes. available_sizes are the sizes not sold out; Revolve shows no unit counts. ${PRICES} Not offered: ratings, reviews, store stock. A style number Revolve does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(5).max(20).optional()
        .describe("Revolve's style number: items[].id of search_revolve or get_revolve_category, e.g. LFUO-WD76. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a Revolve product link, e.g. https://www.revolve.com/la-fuori-botanical-symphony-printed-bodycon-dress-in-printed/dp/LFUO-WD76/."),
      country,
    },
    post("product"),
  );
}
