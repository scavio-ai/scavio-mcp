import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/entertainmentearth.ts: Entertainment Earth (entertainmentearth.com, the US store), US
// only, USD. 1 credit per tool. Rules the backend enforces and zod here does not: listing needs exactly one of path or
// url; product needs sku or url (if both, the same product); filters are {facet name: value or [values]}, names as an
// answer's facets[].attribute gives them (e.g. Theme, Product Type, Company; not a fixed list), at most 8 names and 10
// values each; a value is the plain text facets[].options[].value shows (e.g. Monsters, Inc.), sent as is and never
// split on commas, and may not contain "|" or "__"; on deals, sort, page, page_size, filters and availability apply to
// section not_mint only. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["best_sellers", "price_asc", "price_desc", "newly_added", "hot_off_the_truck", "name_asc", "name_desc"] as const;
const AVAILABILITY = ["in_stock", "pre_order"] as const;
const KINDS = ["company", "theme", "product_type", "character"] as const;
const SECTIONS = ["deals", "not_mint"] as const;
const MAX_PAGE = 200;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Entertainment Earth (entertainmentearth.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by Entertainment Earth and was_price a struck price shown next to it (null when none is shown); Scavio computes no discount or saving.";
const STOCK =
  "availability is the site's own stock words (e.g. In Stock, Sold Out, Estimated to Arrive in February 2027); arrival_month is the pre-order arrival month and year exactly as shown (the site gives no day and none is added); stock_note is the site's own low-stock words.";
const ITEM =
  "sku, name, url, image, price, was_price, price_label, availability, arrival_month, pre_order, stock_note, ribbons [{label, date}], variants [{sku, label, price, availability, url}], free_usa_shipping, company, theme, product_type, collection, character, studio, special_feature";
const GRID = `filters, sort, site_sort, availability, page, site_page, page_size, total, has_more, count, items [{${ITEM}}], applied_filters (the site's own echo of the refinements it applied), facets [{attribute, label, options [{value, label, count, selected}]}] (count is the site's own), notes`;
const SLOW = "Answers take about 3 to 15 s and can reach about 60 s. Allow a client timeout of 180 s.";
const TIMEOUT = "Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the Entertainment Earth US store, prices in USD. No other market is offered.");
const filterValue = z.union([z.string().min(1).max(120), z.array(z.string().min(1).max(120)).min(1).max(10)]);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("best_sellers, price_asc, price_desc, newly_added, hot_off_the_truck, name_asc or name_desc (the site's seven sorts). Omitted: the site's default order."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.union([z.literal(60), z.literal(99), z.literal(198)]).optional()
    .describe("Items per page: 60 (default), 99 or 198 (the site's own page sizes)."),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The grid\'s own refinements: an answer\'s facets[].attribute (e.g. Theme, Product Type, Company, Character, ETA, Price) to one options[].value or an array of up to 10 values, at most 8 names, e.g. {"Theme": "Monsters, Inc.", "Product Type": ["Vinyl Figures", "Action Figures"]}. Each value is the plain text options[].value shows, sent as is; a value with a comma (e.g. Monsters, Inc.) is one value, never split, and the price band $251+ keeps its plus. Several values of one name match any of them.'),
  availability: z.enum(AVAILABILITY).optional()
    .describe("in_stock or pre_order (the site's own Show: In-Stock / Pre-Order). Omitted: all."),
};

export function registerEntertainmentearthTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/entertainmentearth/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_entertainmentearth",
    `Keyword or item number search on ${SITE} The site's seven sorts, filters as facet names from an answer's facets, availability (in_stock / pre_order), 60 / 99 / 198 per page. A keyword the site answers with one of its landing pages returns that page's items, named in landing_page {path, url}; an item number the site sends to its product returns product {sku, url} (send the sku to get_entertainmentearth_product). Returns ${ECHO}, query, landing_page, product, ${GRID}. ${PRICES} ${STOCK} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords or an item number, e.g. black series. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_entertainmentearth_listing",
    `The items of one listing page (a theme, product type, company, character, collection or shop page, or a combination) on ${SITE} Same filters, availability, sorts and paging as search_entertainmentearth. Returns ${ECHO}, path, canonical_url, ${GRID}. ${PRICES} ${STOCK} A path that is not a listing is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(3).max(300).optional()
        .describe("A listing path as the site links it: a theme (/s/godzilla/t), product type (/s/vinyl-figures/p), company (/s/hasbro/c), character (/s/ghidorah/h), collection (.../o) or shop (/s/not-mint/s), or a combination (/s/godzilla/action-figures/tp); paths come from get_entertainmentearth_categories, suggestions and product specs. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.entertainmentearth.com/s/godzilla/t (its own filters, page size, page and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("listing"),
  );

  server.tool(
    "get_entertainmentearth_product",
    `One product as its product page shows it on ${SITE} Returns ${ECHO}, requested_sku, sku, name, url, brand, price, was_price, savings_text (the site's own savings words, as shown), availability, arrival_month, pre_order, in_stock, sold_out, sizes [{sku, label, price, selected, url}] (apparel sizes, each with its own item number), stock_note, free_usa_shipping, mint_condition_guaranteed, condition_notice (the site's notice on items sold as Not Mint), shipping_notes, upc, company, theme, product_type, character, collection, studio, age, country_of_origin, package {height, width, length, weight}, specs [{name, value, path}], breadcrumbs, see_all, images, complete_your_collection, also_bought, notes. ${PRICES} ${STOCK} A spec, breadcrumb or see_all path goes to get_entertainmentearth_listing. The site shows no reviews. A dead item number is a charged 404. ${SLOW} ${ONE}`,
    {
      sku: z.string().regex(/^\s*[A-Za-z0-9]{3,24}(?:(?: |___)[A-Za-z0-9][A-Za-z0-9-]{0,23})?\s*$/).optional()
        .describe("An Entertainment Earth item number: items[].sku of search or listing, or the code ending a product link, e.g. SUP82734Z (a sized item adds its size, e.g. BWPCUNI XXX-LARGE). Send sku or url."),
      url: z.string().min(20).max(600).optional()
        .describe("Or a product link, e.g. https://www.entertainmentearth.com/product/gi-joe-classified-series-208-duke-6inch-action-figure/hsg2286."),
      country,
    },
    post("product"),
  );

  server.tool(
    "get_entertainmentearth_categories",
    `The site's A-Z category pages (companies, themes, product types, characters) on ${SITE} Returns ${ECHO}, kind, letter, title, count, categories [{name, count, path, url, image}], letters [{letter, available}], notes. count is each category's item count as shown by the site (letter all lists names without counts or images); letters are the site's own A-Z links (available false: nothing under that letter). Send a category's path to get_entertainmentearth_listing. ${TIMEOUT} ${ONE}`,
    {
      kind: z.enum(KINDS).optional().describe("company (default), theme, product_type or character."),
      letter: z.string().min(1).max(3).optional()
        .describe("top (the site's Top 100, default), all, one letter a-z, or # (names starting with a digit)."),
      country,
    },
    post("categories"),
  );

  server.tool(
    "get_entertainmentearth_deals",
    `The site's deals page (its current offers, each with its own details text and the items it shows) or, with section not_mint, its discounted Not Mint listing (items whose packaging is not guaranteed mint, with the struck price next to the price), on ${SITE} deals returns ${ECHO}, section, count (items across the offers), sections [{title, path, url, details, items [{${ITEM}}]}], notes; not_mint returns ${ECHO}, section, path, ${GRID}. sort, page, page_size, filters and availability apply to not_mint only (the deals page is one page). ${PRICES} ${SLOW} ${ONE}`,
    {
      section: z.enum(SECTIONS).optional()
        .describe("deals (default): the site's deals page and its current offers; not_mint: the site's discounted Not Mint listing."),
      ...gridFields,
    },
    post("deals"),
  );

  server.tool(
    "get_entertainmentearth_drop_zone",
    `The site's Drop Zone calendar of upcoming product launches on ${SITE} Returns ${ECHO}, count, drops [{status, date, time, label, titles, product {sku, url}, image}], notes. date and time (Pacific Time) are exactly as shown, and the site shows no year; label is the site's own company / product type line and titles the item names when it shows them. A launch that has happened carries the site's own status (e.g. Just Dropped) and the product it links to (send its sku to get_entertainmentearth_product). Launch times are set and changed by the site. ${TIMEOUT} ${ONE}`,
    { country },
    post("drop-zone"),
  );

  server.tool(
    "get_entertainmentearth_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count, suggestions [{term, type, count, path, url, query}], notes. type is the site's own kind (shop, theme, collection, character, company or item); a suggestion with a path opens a listing (send it to get_entertainmentearth_listing) and an item suggestion carries query (send it to search_entertainmentearth). A suggestion's count is the site's own figure as given (null when 0) and is not always the listing's total, which get_entertainmentearth_listing returns. ${TIMEOUT} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. godz. Required."),
      country,
    },
    post("suggestions"),
  );
}
