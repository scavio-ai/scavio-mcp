import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/msi.ts: the MSI store (us-store.msi.com: laptops, desktops, monitors, graphics cards,
// motherboards, components, gaming gear), US only, USD, no country parameter. 1 credit on every tool. Rules the backend
// enforces and zod here does not: query must hold a letter or a digit; sort aliases (price_low_to_high, rating, ...) are
// read too; filters are the store's filter ids (1 to 6 digits); category takes exactly one of path or url, product
// exactly one of id or url, and a url must be a link on us-store.msi.com; a product id may come in its SKU_ form. A path
// or product the store does not have is a charged 404 (a menu landing page that is not a listing too); reviews of an
// unknown id answer the same empty panel as a product without reviews. Usually 1 to 5 s (up to about 15 s for 100 rows
// a page), allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "rating_desc", "rating_asc", "model_asc", "model_desc"] as const;

const SITE = "the MSI store (us-store.msi.com, MSI's own US store: laptops, desktops, monitors, graphics cards, motherboards, components and gaming gear)";
const MARKET = "Store: the US store only, prices in USD.";
const PRICES =
  "Prices are in USD as shown by the MSI store: price is the price it asks now and was_price the price it shows struck through next to it (null when it shows one price), each with its text as shown; offer_label is the store's own text above them (e.g. Limited Time Offer) and discount the store's own discount figure in USD (0 when it gives none). Savings are never computed.";
const AVAILABLE =
  "available is true when the store shows its buy button for the item and false when it shows Notify Me in its place.";
const ROW = "{id, name, url, image, price, price_text, was_price, was_price_text, offer_label, discount, available, categories, highlights, position}";
const TIME = "Usually 1 to 5 s (up to about 15 s for 100 rows a page); allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with MSI.";

const sort = z.enum(SORTS).optional()
  .describe("relevance (default, the store's own order), name_asc, name_desc, price_asc, price_desc, rating_desc, rating_asc, model_asc or model_desc.");
const page = z.number().int().min(1).max(200).optional()
  .describe("The page of results, 1 to 200 (default 1).");
const productId = z.union([z.string().min(1).max(12), z.number().int().positive()]);

export function registerMsiTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/msi/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_msi",
    `What the search box of ${SITE} finds for the words typed: up to 100 rows a page (12 by default, as on the store's own page) with the store's total, the price as shown, the struck-through price and offer text, the store's own discount figure, whether the store offers the item for purchase now, its category path and key points; the store's nine sorts (name, price, rating, model). The store's search matches words in product names, so accessories often come first: for a product line (e.g. Stealth GS gaming laptops) use get_msi_category. ${MARKET} Returns store, country, currency, query, sort, page, page_size, total, total_pages, count, has_more, items [${ROW}], sorts, notes. Send items[].id to get_msi_product and get_msi_reviews. ${PRICES} ${AVAILABLE} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the store's search box; a model name works best, e.g. MAG 271QPX or rtx 5070."),
      sort,
      page,
      page_size: z.number().int().min(1).max(100).optional()
        .describe("Rows per page, 1 to 100 (default 12, as on the store's own page)."),
    },
    post("search"),
  );

  server.tool(
    "get_msi_category",
    `One listing of ${SITE} by its path or link: a product line or series (e.g. Stealth GS gaming laptops, MAG gaming monitors, AMD B850 motherboards) or a deals listing (promotions, last chance clearance, certified refurbished, under Sale/...). The same rows as search_msi, the store's filters for the listing (processor, graphics, memory, storage, screen size and more; the store shows no counts) with the ones applied marked, its sorts and paging. Filter ids the store did not apply come back in unmatched_filters. ${MARKET} Returns store, country, currency, path, url, page_title, filters, unmatched_filters, sort, page, page_size, total, total_pages, count, has_more, items [${ROW}], facets [{name, options [{id, name, selected}]}], sorts, notes. ${PRICES} ${AVAILABLE} A path the store does not have is a charged 404, and so is a menu landing page that is not a product listing (e.g. Lucky Deals, Copilot+ PC). ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A listing as a store path: categories[].path of get_msi_categories, e.g. Laptops/Gaming-Series/Stealth-GS-Series, Monitors/Gaming-Monitors/MAG-Series-Monitor or Sale/Refurbished/Certified-NB. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on the store, e.g. https://us-store.msi.com/Sale/LAST-CHANCE-CLEARANCE/Laptop-Deals."),
      filters: z.array(z.union([z.string().min(1).max(10), z.number().int().positive()])).max(20).optional()
        .describe('The store\'s filter ids: facets[].options[].id of an answer for the same listing, e.g. ["158"]. Up to 20; several ids narrow the listing as the store does.'),
      sort,
      page,
      page_size: z.number().int().min(1).max(60).optional()
        .describe("Rows per page, 1 to 60 (default 12, as on the store's own page)."),
    },
    post("category"),
  );

  server.tool(
    "get_msi_product",
    `One product of ${SITE} by its id or link: the price as shown, the struck-through price and offer text, the store's own discount figure, whether the store offers it for purchase now and its stock line (e.g. In Stock, Out of Stock), category path, model number and condition (new or certified refurbished), the store's warranty badge text, key points, the options the store offers with it (required bundles with the add-on price shown next to each choice, and included offers), its full specification table and images. ${MARKET} Returns store, country, currency, requested, product {id, name, url, images, price, price_text, was_price, was_price_text, offer_label, discount, available, availability, categories, model, condition, warranty, highlights, options [{id, name, required, values [{id, name, price_add, price_add_text}]}], specs [{name, value}]}, notes. Star ratings and reviews come from get_msi_reviews with the same id. ${PRICES} ${AVAILABLE} Option prices are the add-on prices as shown; a configured total is never computed. A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: productId.optional()
        .describe("The store's product id: items[].id of search_msi or get_msi_category, or suggestions[].id of get_msi_suggestions, e.g. 2134 (the SKU_2134 form works too). Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on the store, e.g. https://us-store.msi.com/MAG-271QPX-QD-OLED."),
    },
    post("product"),
  );

  server.tool(
    "get_msi_reviews",
    `The reviews ${SITE} shows for one product in its own review panel, 3 a page, newest first: the overall star average and review count, the count per star, the store's average per aspect (Performance, Feature, Value, Reliability), and each review's stars, title, text, date, the store's use questions with the reviewer's answers, and its aspect stars. Reviewer names are never returned. The store answers a product id it does not have with the same empty panel as a product without reviews: check the id with get_msi_product when it matters. ${MARKET} Returns store, country, currency, product_id, page, total_pages, has_more, rating {average, count, distribution, aspects}, count, reviews [{rating, title, text, date, answers [{question, answer}], aspects}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: productId
        .describe("The store's product id: items[].id of search_msi or get_msi_category, or product.id of get_msi_product, e.g. 2134."),
      page: z.number().int().min(1).max(200).optional()
        .describe("The page of reviews, 3 a page (default 1)."),
    },
    post("reviews"),
  );

  server.tool(
    "get_msi_suggestions",
    `The products ${SITE} suggests as words are typed into its search box: up to 5, in its own order, each with its id, name and link (id is null for a suggestion that links to a listing rather than a product). Send an id to get_msi_product. ${MARKET} Returns store, country, currency, query, count, suggestions [{id, name, url}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("The first letters or words of a product name, as typed into the store's search box, e.g. stealth."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_msi_categories",
    `The menu of ${SITE}: groups (laptops, desktops, monitors, graphics cards, motherboards, components, gaming gear, EV solutions, sales), their product lines and series, each with the path to send to get_msi_category (null for a group the store does not link). The SALES group holds the store's promotions, last chance clearance and certified refurbished listings; a few entries are landing pages rather than product listings (get_msi_category answers those with a not-found). ${MARKET} Returns store, country, currency, count, categories [{name, path, url, children [{name, path, url, children}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("categories"),
  );
}
