import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/overclockers.ts: Overclockers UK (www.overclockers.co.uk: PC components, graphics
// cards, gaming PCs and laptops, peripherals), the UK store only, GBP including VAT, no country parameter. 1 credit on
// every tool. Rules the backend enforces and zod here does not: query must hold a letter or a digit; sort aliases
// (price_low_to_high, rating, most_sold, ...) are read too; filters are the store's facet ids (letters, digits and _)
// with at most 6 facets and 10 values each, never price / category / promotion (they have their own parameters);
// price_min <= price_max; promotion is a value of the promotion facet; category takes exactly one of path or url and the
// url must be a listing link on www.overclockers.co.uk; product takes exactly one of id or url, the id is the store's
// product code (e.g. GRA-MSI-04633) and the url a product page of the store. A path or product the store does not have
// is a charged 404. Usually 2 to 8 s, allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SORTS = ["relevance", "best_rated", "name_asc", "name_desc", "price_asc", "price_desc", "newest", "best_selling"] as const;

const SITE = "Overclockers UK (www.overclockers.co.uk: PC components, graphics cards, gaming PCs and laptops, monitors, peripherals, cooling and networking)";
const MARKET = "Store: the UK store only, prices in GBP including VAT (the store also ships to Ireland, in GBP).";
const PRICES =
  "Prices are as shown by Overclockers UK in GBP including VAT: price is the price it asks now and was_price the price it shows struck through next to it (null when it shows one price), each with its text as shown; badges are the store's own labels (e.g. Save 2%, Offer, Top Seller, B Grade). Savings are never computed.";
const STOCK =
  "availability is the store's own stock line (In Stock, Pre Order, Built To Order, Out of Stock) and availability_status its status id (in-stock, preorder, preorder-without-date, built-to-order, out-of-stock); the store shows no unit counts.";
const RATING =
  "rating and review_count are the star average and review count the store shows; review texts are not returned.";
const ROW =
  "{id, name, url, image, brand, categories, summary, price, price_text, was_price, was_price_text, availability, availability_status, rating, review_count, badges, views_label, position}";
const LISTING_OUT = `filters, unmatched_filters, price_min, price_max, promotion, sort, page, page_size, total, total_pages, count, has_more, items [${ROW}], facets [{id, name, values [{value, label, selected}]}], price_range {min, max}, subcategories [{name, path, count, selected}], sorts, notes`;
const TIME = "Usually 2 to 8 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Overclockers UK.";

const filterValue = z.union([z.string().min(1).max(100), z.number(), z.boolean()]);
const listing = {
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
    .describe('The store\'s refinements as an object of facet id to one value or a list: facets[].id and facets[].values[].value of an answer, e.g. {"brand": ["ASUS", "Western Digital"], "availabilityStatus": "in-stock"} (facets differ by listing: availability, brand, rating, labels and the category\'s own specifications). Several values of one facet widen it, several facets narrow it, as on the store; a value with spaces is sent as typed. Up to 6 facets and 10 values each; values the store did not apply come back in unmatched_filters.'),
  price_min: z.number().min(0).max(100000).optional()
    .describe("Lowest price in GBP including VAT."),
  price_max: z.number().min(0).max(100000).optional()
    .describe("Highest price in GBP including VAT."),
  promotion: z.string().min(1).max(40).optional()
    .describe("A promotion id: a value of the promotion facet of an answer, e.g. 0077."),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default, the store's own order), best_rated, name_asc, name_desc, price_asc, price_desc, newest or best_selling: the store's own sorts."),
  page: z.number().int().min(1).max(100).optional()
    .describe("The page of results, 40 rows a page as on the store's own page, 1 to 100 (default 1)."),
};

export function registerOverclockersTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/overclockers/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_overclockers",
    `What the search of ${SITE} finds for the words typed: 40 rows a page with the store's total, the price as shown, the struck-through price, the stock line, the star average and review count, brand, category path, key specification line and badges; the store's refinements (brand, availability, rating, labels, specifications) as filters, a price range, promotions and the store's eight sorts (relevance, best rated, name A to Z or Z to A, price low to high or high to low, newest, best selling). ${MARKET} Returns store, country, currency, query, ${LISTING_OUT}. Send items[].id to get_overclockers_product and subcategories[].path to get_overclockers_category. ${PRICES} ${STOCK} ${RATING} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the Overclockers UK search box, e.g. rtx 5070."),
      ...listing,
    },
    post("search"),
  );

  server.tool(
    "get_overclockers_category",
    `One listing of ${SITE} by its path or link: a category (e.g. graphics cards, gaming PCs, gaming monitors), a deals listing (flash deals, bundle deals, per-category deals), promotions, clearance or a refurbished section. The same rows as search_overclockers, the refinements for the listing with the ones applied marked, a price range, promotions, its sub-categories with their counts, its sorts and paging; query narrows the listing with words, as the store's search category links do. ${MARKET} Returns store, country, currency, path, url, page_title, query, ${LISTING_OUT}. ${PRICES} ${STOCK} ${RATING} A path the store does not have is a charged 404, and so is a menu entry that is a landing page rather than a product listing. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A listing as a store path: categories[].path of get_overclockers_categories or subcategories[].path of an answer, e.g. pc-components/graphics-cards, deals/flash-deals or monitors/refurbished-monitors. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on Overclockers UK, e.g. https://www.overclockers.co.uk/deals/bundle-deals."),
      query: z.string().min(1).max(100).optional()
        .describe("Words to narrow the listing with, e.g. rtx 5070."),
      ...listing,
    },
    post("category"),
  );

  server.tool(
    "get_overclockers_product",
    `One product of ${SITE} by its product code or link: the price as shown, the struck-through price, badges, the stock line, the store's own line on where it sells the item (e.g. Only available to United Kingdom and Ireland), the delivery date it shows for its premium UK delivery when one is shown, its standard delivery price and transit days, EAN and manufacturer part number, brand, the category breadcrumb with each listing's path, the star average and review count, the key specification line, its full specification table, images and, for a configurable bundle, the part the store selects by default in each section (the other choices are not returned). ${MARKET} Returns store, country, currency, requested, product {id, name, url, brand, gtin, mpn, images, price, price_text, was_price, was_price_text, availability, availability_status, sold_to, delivery_estimate, standard_delivery {price, transit_days_min, transit_days_max}, summary, categories [{name, path}], rating, review_count, badges, views_label, configuration [{section, selected_id, selected_name}], specs [{group, name, value}]}, notes. ${PRICES} ${STOCK} ${RATING} A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(3).max(60).optional()
        .describe("The store's product code: items[].id of search_overclockers or get_overclockers_category, or products[].id of get_overclockers_suggestions, e.g. GRA-MSI-04633. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on Overclockers UK, e.g. https://www.overclockers.co.uk/msi-geforce-rtx-5070-ventus-2x-oc-12gb-gddr7-pci-express-graphics-card/GRA-MSI-04633.html."),
    },
    post("product"),
  );

  server.tool(
    "get_overclockers_suggestions",
    `What the search box of ${SITE} suggests as words are typed, in its own order: suggested searches, products with their codes and links, categories with their paths and the listing above each, and the store's popular searches. Send a product id to get_overclockers_product and a category path to get_overclockers_category. ${MARKET} Returns store, country, currency, query, count, searches, products [{id, name, url, image}], categories [{name, path, parent}], popular_searches, notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("The first letters or words of a search, as typed into the store's search box, e.g. rtx."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_overclockers_categories",
    `The menu of ${SITE}: about 1,100 entries in 15 departments (PC systems, laptops, PC components, peripherals, monitors, cooling, networking, deals, clearance and more), their categories and sub-categories, each with the path to send to get_overclockers_category. Deals (flash deals, bundle deals, per-category deals), clearance and refurbished sections are listings too; a few menu entries are landing pages rather than product listings (get_overclockers_category answers those with a not-found). ${MARKET} Returns store, country, currency, count, categories [{name, path, url, children [{name, path, url, children}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("categories"),
  );
}
