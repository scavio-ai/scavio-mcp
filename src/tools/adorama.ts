import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/adorama.ts: Adorama (adorama.com), US store only, USD. 1 credit on every tool.
// Rules the backend enforces and zod here does not: filters take the site's own facet names and option values (at most 10
// values a facet, 20 in all; item condition goes through condition, never filters), the price range goes once (price_min /
// price_max or filters "Price Range"), price_min <= price_max; category takes exactly one of path or url and no query;
// product takes exactly one of sku or url, the url must be a product page of the site. An unknown SKU or category path is
// a charged 404; a visitor check or an unreachable site is an uncharged 502 / 503. Search usually 3 to 20 s, allow 180 s;
// category and product usually 2 to 10 s, allow 120 s. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["relevance", "price_asc", "price_desc", "savings", "newest", "rating"] as const;

const SITE = "Adorama (adorama.com, the New York photo, video, audio and electronics store)";
const MARKET = "Store: United States only, prices in USD.";
const ITEM =
  "{sku, name, brand, url, image, maker_part, category, price, list_price, new_item_price, lowest_used_price, rebate_savings, badge, condition, refurbished, used_grades, variant_count, in_stock, stock_status, stock_note, pre_order, available_to_buy, no_returns, store_pickup, in_store, rating, rating_count}";
const LIST = `Returns store, country, currency, query, category, condition, sort, filters, price_range, searched_for, corrected_from, unmatched_filters, page, page_size, total, new_count, used_count, pages, count, has_more, items [${ITEM}], facets [{id, name, options [{value, name, count, selected}]}], categories [{name, path, count, subcategories}], parent_category, category_path [{name, path}], opened_product, notes.`;
const USED =
  "A used item stands for a group of used units: variant_count of them, used_grades their grade range, price the lowest unit price; get_adorama_product with its sku lists every unit with its own grade and price.";
const PRICES =
  "Prices are in USD as shown by Adorama: price is the price it shows now, list_price the higher price it shows beside it when it shows one, sale_ends the end of its own sale price and rebate_savings the total of the mail-in rebates it lists. Savings are never computed.";
const STOCK =
  "Stock is Adorama's own status and wording (In Stock, Backordered with its ships-in text, Pre Order Now with its date) with its own flags for pickup at its New York City store; Adorama shows no unit counts.";
const FILTERS =
  'Adorama\'s own filters, one value or a list per facet: {facet: value or [values]}, with facets[].id and facets[].options[].value of an answer, e.g. {"Brand": "Sony", "Lens Mount": "Sony E"} or {"Brand": ["Sony", "Sigma"]} (facets differ by category: Brand, Price Range, Ratings & Reviews, Filter By, In Store Pick Up, Discount, Lens Mount and more). Values are matched case-insensitively; a value Adorama did not apply comes back in unmatched_filters. At most 10 values a facet, 20 in all; the item condition goes through condition.';
const REFUSED =
  "When Adorama asks for a visitor check or does not answer, the answer is an uncharged 502 or 503: try again in a little while.";
const TIME_SEARCH = "Usually 3 to 20 s, at times about a minute; allow 180 s.";
const TIME = "Usually 2 to 10 s, at times about 25 s; allow 120 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Adorama.";

const country = z.enum(["us"]).optional()
  .describe("us (default): the US store, the only one offered. Prices are in USD.");
const filterValue = z.union([z.string().min(1).max(100), z.number()]);
const listing = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("relevance (default, Adorama's own Relevancy order), price_asc, price_desc, savings (Adorama's own percent-savings order), newest or rating."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
    .describe(FILTERS),
  price_min: z.number().int().min(0).max(1_000_000).optional()
    .describe("Lowest price in whole USD (Adorama's own price range). Send the range here or as filters Price Range, not both."),
  price_max: z.number().int().min(0).max(1_000_000).optional()
    .describe("Highest price in whole USD."),
  page: z.number().int().min(1).max(100).optional()
    .describe("The page of results, 1 to 100, 24 items a page (default 1)."),
};

export function registerAdoramaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/adorama/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_adorama",
    `What ${SITE} finds for the words typed: 24 items a page with Adorama's total and its own new / used split, price and list price, used items with their grade range and unit count, stock status, pre-order and refurbished flags, rating and review count, rebate total and badge. Narrow by condition (new or used), by category and by Adorama's own filters with counts (brand, price range, rating, discount, NYC store pickup and the category's own specs such as lens mount or resolution); six sorts. Words that are exactly an Adorama SKU open that product: the answer then holds that one item and opened_product names it. When Adorama searches for other words than the ones sent, searched_for and corrected_from say so. ${MARKET} ${LIST} Send items[].sku to get_adorama_product and categories[].path to get_adorama_category. ${USED} ${PRICES} ${STOCK} ${REFUSED} ${TIME_SEARCH} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(120)
        .describe("Words typed into Adorama's search box, e.g. sony a7 iv or shotgun microphone."),
      category: z.string().min(1).max(400).optional()
        .describe("Search inside one category: a categories[].path of an answer (e.g. Photography/Cameras) or an Adorama /l/ link."),
      condition: z.enum(["all", "new", "used"]).optional()
        .describe("all (default), new or used (Adorama's used and open-box items). There is no refurbished filter: items carry a refurbished flag."),
      ...listing,
    },
    post("search"),
  );

  server.tool(
    "get_adorama_category",
    `One category of ${SITE} by its path or link (e.g. Photography/Cameras/Mirrorless-Cameras or Audio/Microphones): 24 items a page with the same fields, filters, sorts and price range as search_adorama, new items by default (Adorama's own category view) or used items, and the category's subcategories and parent for browsing. ${MARKET} ${LIST} A path Adorama does not know is a charged 404. ${USED} ${PRICES} ${STOCK} ${REFUSED} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A category path as Adorama writes it: categories[].path or category_path[].path of an answer, e.g. Audio/Microphones. Send path or url, not both."),
      url: z.string().min(20).max(400).optional()
        .describe("Or an Adorama category link, e.g. https://www.adorama.com/l/Audio/Microphones."),
      condition: z.enum(["new", "used"]).optional()
        .describe("new (default, Adorama's own category view) or used."),
      ...listing,
    },
    post("category"),
  );

  server.tool(
    "get_adorama_product",
    `One product of ${SITE} by SKU or page link: price, list price, sale end date, mail-in rebate total, stock status and expected date, UPC and maker part number, gray-market, refurbished, discontinued and no-returns flags, what is in the box, highlights, category path, every variant (colors and kits each with its own price and stock, or every used unit with its grade, price and what is included), NYC store pickup flags, Adorama's review summary with its star breakdown, its Q&A counts and up to the 30 newest review texts (title, text and date only, never a reviewer's name). ${MARKET} Returns store, country, currency, requested, sku, selected_variant, name, brand, model, url, image, upc, maker_part, condition, refurbished, gray_market, discontinued, pre_order, no_returns, available_to_buy, price, list_price, new_item_price, on_sale, sale_ends, rebate_savings, badge, in_stock, stock_status, stock_note, expected, store_pickup, in_store, category_path, in_the_box, highlights, used_options_text, new_item, variants [{sku, name, url, condition {code, name}, options, colors, upc, maker_part, price, list_price, new_item_price, on_sale, sale_ends, badge, in_stock, stock_status, stock_note, expected, pre_order, available_to_buy, store_pickup, in_store, includes}], rating, rating_count, review_count, star_breakdown [{stars, count, percent}], questions, answers, reviews [{title, text, date}], notes. A used unit's SKU opens its group. A SKU Adorama does not know is a charged 404. ${PRICES} ${STOCK} ${REFUSED} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      sku: z.string().min(2).max(30).optional()
        .describe("The item's Adorama SKU: items[].sku of search_adorama or a variants[].sku, e.g. ISOA7M4. Send sku or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an Adorama product page link, e.g. https://www.adorama.com/sony-alpha-a7-iv-mirrorless-camera-body-34mp-full-frame-4k/p/isoa7m4."),
      country,
    },
    post("product"),
  );
}
