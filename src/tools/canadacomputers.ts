import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/canadacomputers.ts: Canada Computers & Electronics' own online store (PC components,
// graphics cards, laptops, monitors, networking), Canada only, CAD, language en (default) or fr. 1 credit on every tool.
// search and category: 12 items a page (CC_PAGE_SIZE), page 1 to 500 (CC_MAX_PAGE), sorts CC_SORTS (best_match =
// default), up to 8 filter ids (CC_MAX_FILTERS) from facets[].values[].id, price_min / price_max 0 to 100000
// (CC_PRICE_MAX). Rules the backend enforces and zod here does not: language and sort aliases (fr-ca, qc, french;
// price_low_to_high, popular ...); country only ca; search category is a categories[].value path ("Name|id>Name|id");
// filters cannot carry price or category keys; price_max must be above price_min; category is a number or a store
// category link; product takes url or id (url wins), the url a store product page; a language that disagrees with a
// link is a 400. An unknown category or product id is a charged 404. One backend time constant: TIME. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["best_match", "best_selling", "best_rating", "price_asc", "price_desc", "most_reviews"] as const;

const SITE = "Canada Computers' own online store (Canada Computers & Electronics)";
const MARKET = "Canada only, prices in CAD; language en (default) or fr (the French store: French names, descriptions and filter values, prices in CAD).";
const PRICES =
  "Prices are as shown by Canada Computers to a visitor who is not signed in: price is the price the listing shows, regular_price the struck price it shows next to a discount and save_amount / save_percent the saving it shows (null when it shows none). Savings are never computed. A member deal shows its member price only after sign-in: member_deal names it and the member price is never returned; member_price_badge marks an item Canada Computers badges with a member price.";
const ITEM =
  "{id, item_code, name, url, summary, image, price, regular_price, save_amount, save_percent, price_from, clearance, open_box, member_deal, member_price_badge, in_store_only, in_store_saving, coupon {discount, unit, limit_per_order}, promotion_label, rating {average, count}, free_shipping, online {available, message}, in_store {available, message}, available_for_order, preorder, backorder, special_order, limit_per_customer}";
const LISTING =
  "sort, filters, price_min, price_max, page, pages, per_page, total, count, items [" + ITEM + "], facets [{id, name, values [{id, name, count, selected}]}], price_ranges [{from, to, count}], sorts";
const AVAILABILITY =
  "online and in_store carry Canada Computers' own availability flags and messages as shown; for the units shown online and at each store, send items[].url or items[].id to get_canadacomputers_product.";
const TIME = "Usually 2 to 30 s; allow 180 s.";
const SLOW = "Allow a client timeout of at least 180 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Canada Computers & Electronics.";

const language = z.string().min(2).max(12).optional()
  .describe("en (default) or fr: the French store answers with French names, descriptions and filter values, prices still in CAD.");
const country = z.string().min(2).max(10).optional()
  .describe("Optional: ca. Canada Computers serves Canada only; leave it out.");
const page = z.number().int().min(1).max(500).optional()
  .describe("Page number, 1 (default) to 500; 12 items a page. pages in the answer is the page count.");
const sort = z.enum(SORTS).optional()
  .describe("best_match (default), best_selling, best_rating, price_asc, price_desc or most_reviews: the sorts of Canada Computers' own sort menu.");
const filters = z.array(z.string().min(1).max(200)).max(8).optional()
  .describe("Up to 8 filter ids as facets[].values[].id of an earlier answer lists them, e.g. brand=ASUS, currentOffers=On Sale, customerReviews=4 & Up or stockAvailability=Ottawa|OD (shown in stock at that store). Several values of one filter match any of them; values of different filters narrow the results the way Canada Computers' own filter panel does. Use price_min / price_max for prices and category for categories.");
const priceMin = z.number().min(0).max(100000).optional()
  .describe("Lowest price in CAD (Canada Computers' own price filter).");
const priceMax = z.number().min(0).max(100000).optional()
  .describe("Highest price in CAD (Canada Computers' own price filter); must be above price_min.");

export function registerCanadacomputersTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/canadacomputers/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_canadacomputers",
    `One page of 12 items of ${SITE} search for the words typed: graphics cards, CPUs, SSDs, motherboards, laptops, monitors, networking and the rest of the store. In Canada Computers' best match order or by best selling, rating, price or review count, narrowed by its own filters (brand, current offers such as on sale, clearance or open box, in stock at a given store, rating, specs), a price range or a category, with Canada Computers' total and page count, every filter with its value counts, the categories of the results with counts and price-band counts. Each item with its id, item code, name, link, summary, image, price, regular price and saving as shown, clearance, open box, member deal flag, in-store-only flag and in-store saving, coupon, promotion text, rating and count, free shipping, the online and in-store availability messages as shown, preorder, backorder and special order flags and the per-customer limit. ${MARKET} Returns store, country, language, currency, query, category, no_match, ${LISTING}, breadcrumb [{id, name}], categories [{id, name, count, value}], notes. Words Canada Computers matches nothing for answer no_match true with no items. Send a categories[].value as category to narrow the search; categories[].id also works with get_canadacomputers_category. ${AVAILABILITY} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search words, as typed in Canada Computers' own store search, e.g. rtx 5070, nvme ssd, ryzen 7 9800x3d, 27 inch 1440p."),
      category: z.string().min(1).max(300).optional()
        .describe('Narrow to a category: a categories[].value from an earlier search answer, e.g. "Graphics Cards|914" or "Graphics Cards|914>Desktop Graphics Cards|915".'),
      page,
      sort,
      filters,
      price_min: priceMin,
      price_max: priceMax,
      language,
      country,
    },
    post("search"),
  );

  server.tool(
    "get_canadacomputers_category",
    `One page of 12 items of a category of ${SITE} by its id (e.g. 914 graphics cards, 1291 internal SSDs) or link, with the same sorts, filters and price range as search_canadacomputers, Canada Computers' total and page count, every filter with its value counts, price-band counts, the category path and its subcategories with counts. Same item fields as search_canadacomputers. ${MARKET} Returns store, country, language, currency, category, ${LISTING}, breadcrumb [{id, name}], subcategories [{id, name, count}], notes. Send a subcategories[].id as category to go one level down. An unknown category is a charged 404. ${AVAILABILITY} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(300)
        .describe("A category id as categories[].id, subcategories[].id or breadcrumb[].id gives it, e.g. 914 (graphics cards) or 1291 (internal SSDs), or a Canada Computers category link such as https://www.canadacomputers.com/en/914/graphics-cards (the language is read from the link)."),
      page,
      sort,
      filters,
      price_min: priceMin,
      price_max: priceMax,
      language,
      country,
    },
    post("category"),
  );

  server.tool(
    "get_canadacomputers_product",
    `One product page of ${SITE} by its link or id: name, item code, part number, GTIN, brand, category path, price with the saving and sale end the page shows, clearance badge, member deal flag (its member price is never returned), open box status and the open box or new listing of the same item with its id, link and price, condition, stock state, delivery status, units shown online and at each of the 42 stores (store, code, province, address, today's and tomorrow's hours; units is the exact figure, null when the page shows a capped figure, and units_shown the figure exactly as shown, e.g. 10+), rating with its star distribution, protection plans with prices, return and warranty periods, specs, weight and images. ${MARKET} Returns store, country, language, currency, id, item_code, part_number, gtin, name, title, url, brand, category, breadcrumb, badge, member_deal, price, save_amount, offer_ends, open_box, other_condition {kind, id, url, price}, condition, availability, delivery, free_shipping, rating, rating_distribution [{stars, count, percent}], protection_plan, protection_plans [{term, price}], returns_and_warranty [{name, value}], specs [{name, value}], weight, images, online_stock {units, units_shown}, store_stock [{store, code, province, address, units, units_shown, hours_today, hours_tomorrow}], notes. Prices are as shown by Canada Computers on the product page to a visitor who is not signed in; savings are never computed. Review texts are not returned. An unknown id is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Canada Computers product link as items[].url gives it, e.g. https://www.canadacomputers.com/en/powered-by-nvidia/268300/asus-prime-geforce-rtx-5070-12gb-gddr7-graphics-card-prime-rtx5070-12g.html (the language is read from the link; language, if sent, must agree with it). Send url or id."),
      id: z.string().min(1).max(12).optional()
        .describe("A Canada Computers product id as items[].id gives it (the number in its product links), e.g. 268300, looked up in the store of language."),
      language,
      country,
    },
    post("product"),
  );
}
