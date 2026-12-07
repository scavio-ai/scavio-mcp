import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/pacsun.ts: PacSun (pacsun.com, the US store), US only, USD. 1 credit per tool.
// Rules the backend enforces and zod here does not: category needs exactly one of path or url, store exactly one of
// slug or url; product needs pid or url (if both, the same product); store_stock needs sku alone, or pid / url with
// size; stores needs zip, or latitude and longitude; filters are {refinement id: value or [values]}, ids as an answer's
// facets[].attribute gives them (e.g. brand, size, color, gender, special-offers; not a fixed list), at most 6 ids and
// 10 values each; a value is the plain text facets[].options[].value shows (e.g. Fear of God ESSENTIALS, Graphics &
// Tees), a URL-encoded value accepted too, and may not contain "|" (send several values as an array). min_price /
// max_price are refused. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["featured", "newest", "best_sellers", "price_asc", "price_desc"] as const;
const MAX_PAGE = 100;
const MAX_PAGE_SIZE = 48;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "PacSun (pacsun.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by PacSun and list_price the struck-through list price it shows beside it (null when it shows none); on_sale only says the site shows the price as reduced; price_text and list_price_text are the site's own price texts. promotions are PacSun's own promotion lines and badges its own product tags, returned verbatim as shown (any end date in them is the site's text, not a claim by Scavio). Scavio computes no saving.";
const LIKES = "likes is the site's own like count, exactly as shown.";
const ITEM =
  "pid, name, brand, url, color, color_code, price, price_text, list_price, list_price_text, on_sale, markdown_type, promotions, badges, likes, category, sizes [{size, size_code}], colors [{color, color_code}], image";
const GRID = `filters, sort, site_sort, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], applied_filters (the site's own echo of the refinements it applied), facets [{attribute, label, options [{value, label, count, selected}]}] (count is the site's own where it shows one), notes. A tile's sizes do not say which are in stock: get_pacsun_product has per-size stock`;
const SLOW = "A request can take 20 s or more (a retry included). Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the PacSun US store (pacsun.com), prices in USD. No other market is offered.");
const filterText = z.string().min(1).max(120).regex(/^[^|]+$/, 'A filter value may not contain "|": send several values as an array.');
const filterValue = z.union([filterText, z.array(filterText).min(1).max(10)]);
const department = z.enum(["mens", "womens", "kids"]).optional();
const pid = z.string().regex(/^\s*\d{6,18}\s*$/).optional()
  .describe("A PacSun product id (items[].pid of search or a listing, e.g. 0193519271044) or a variant id (sizes[].sku of get_pacsun_product). Send pid or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.pacsun.com/pacsun/parallel-applique-striped-fleece-hoodie-0193519271044.html.");

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("featured, newest, best_sellers, price_asc or price_desc (the site's five sorts); omitted = the site's default order."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional().describe(`Items per page, 1-${MAX_PAGE_SIZE} (default ${MAX_PAGE_SIZE}).`),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The grid\'s own refinements: an answer\'s facets[].attribute (e.g. brand, size, color, gender, special-offers) to one options[].value or an array of up to 10 values, at most 6 ids, e.g. {"brand": "Fear of God ESSENTIALS", "size": ["M", "L"]}. Each value is the plain text options[].value shows (a URL-encoded value is accepted too). Several values of one id match any of them. The same value works on search, category, brand and sale.'),
};

export function registerPacsunTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/pacsun/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_pacsun",
    `Keyword search on ${SITE} Up to 48 items a page (48 by default), the site's five sorts, filters as refinement ids from an answer's facets. Results are the site's own matches, which are fuzzy: a keyword with no real match can still return items. A keyword the site answers with one of its own pages returns that page's items, named in landing_page. Returns ${ECHO}, query, landing_page, ${GRID}. ${PRICES} ${LIKES} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. graphic tee. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_pacsun_category",
    `The items of one listing page (a category, collection or brand page as the site's menu links it) on ${SITE} Same filters, sorts and paging as search_pacsun. Returns ${ECHO}, path, url, ${GRID}. ${PRICES} ${LIKES} A path that is not a listing page is a charged 404; filters that match nothing answer an empty page. ${SLOW} ${ONE}`,
    {
      path: z.string().min(3).max(300).optional()
        .describe("A listing path as the site's menu links it, e.g. /mens/graphic-tees/, /womens/jeans/baggy/, /kids/hoodies/, /new-arrivals/mens/ or /adidas/mens/. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.pacsun.com/mens/graphic-tees/ (its own filters and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_pacsun_brand",
    `The items of one brand page (optionally its mens, womens or kids page) on ${SITE} Same filters, sorts and paging as search_pacsun. Returns ${ECHO}, brand, department, path, url, ${GRID}. ${PRICES} ${LIKES} A brand without that page is a charged 404. ${SLOW} ${ONE}`,
    {
      brand: z.string().min(1).max(80).describe("The brand page's slug as the site links it, e.g. adidas, levis, north-face or john-galt. Required."),
      department: department.describe("mens, womens or kids: the brand's department page (/adidas/mens/); omitted = the brand's main page."),
      ...gridFields,
    },
    post("brand"),
  );

  server.tool(
    "get_pacsun_sale",
    `The items of the site's sale page (all, mens, womens or kids) on ${SITE} Same filters, sorts and paging as search_pacsun. Returns ${ECHO}, department, path, url, ${GRID}. ${PRICES} ${LIKES} ${ONE}`,
    {
      department: department.describe("mens, womens or kids; omitted = the whole sale page."),
      ...gridFields,
    },
    post("sale"),
  );

  server.tool(
    "get_pacsun_product",
    `One product as its page shows it on ${SITE} Returns ${ECHO}, requested_pid, pid, name, brand, brand_url, url, color, color_code, price, price_text, list_price, list_price_text, on_sale, promotions, badges, likes, breadcrumbs [{name, url}], features, images, colors [{color, color_code, selected, in_stock}], sizes [{size, size_code, sku, in_stock, selectable, availability}], notes. ${PRICES} ${LIKES} sizes are every size of this color with its variant id (sku: send it to get_pacsun_store_stock), the size picker's own in_stock and selectable flags and the product data's own availability: stock words, never unit counts. Each color is its own product id on PacSun. features are the fact lines of the product description. A variant id answers with its product. A dead product id is a charged 404. ${SLOW} ${ONE}`,
    { pid, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_pacsun_store_stock",
    `The site's own in-store pickup status of one size at the nearby stores its pickup check lists for a US ZIP code, nearest first, on ${SITE} Send sku (a variant id) alone, or pid / url with size. Returns ${ECHO}, pid, name, color, sku, size, size_code, zip, count, stores_available, stores [{store_id, name, address, city, state, postal_code, phone, distance_miles, status, available, hours [{day, hours}]}], notes. status is the site's own word for the size at that store, exactly as shown (e.g. Available, Out of Stock): a status only, there are no unit counts; available only says the status reads Available, and stores_available counts those stores. phone is the store's published phone. A size the product does not offer is a charged 404 that lists its sizes. ${SLOW} ${ONE}`,
    {
      sku: z.string().regex(/^\s*\d{6,18}\s*$/).optional()
        .describe("A variant id (sizes[].sku of get_pacsun_product): one size of one product, e.g. 10043635. Send it alone, without pid, url or size."),
      pid,
      url: productUrl,
      size: z.string().min(1).max(40).optional()
        .describe("With pid or url: the size as the product's size picker shows it (sizes[].size, e.g. MED or KIDS 8) or its size_code."),
      zip: z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/).describe("A 5-digit US ZIP code, e.g. 60601: the stores near it. Required."),
      country,
    },
    post("store-stock"),
  );

  server.tool(
    "get_pacsun_stores",
    `The stores the site's own store finder lists near a US ZIP code or a point, nearest first, on ${SITE} Returns ${ECHO}, zip, latitude, longitude, radius, count, stores [{store_id, name, slug, url, address, city, state, postal_code, phone, latitude, longitude, distance_miles, hours [{day, hours}]}], notes. phone is the store's published phone; hours are as the site lists them. A ZIP code is searched from its center point. Send a slug to get_pacsun_store for one store's page. ${ONE}`,
    {
      zip: z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/).optional().describe("A 5-digit US ZIP code, e.g. 92627. Send zip, or latitude and longitude."),
      latitude: z.number().min(-90).max(90).optional().describe("Or a point: latitude, with longitude."),
      longitude: z.number().min(-180).max(180).optional().describe("Longitude, with latitude."),
      radius: z.union([z.literal(15), z.literal(30), z.literal(50), z.literal(100), z.literal(300)]).optional()
        .describe("Miles: 15, 30 (default), 50, 100 or 300 (the store finder's own choices)."),
      country,
    },
    post("stores"),
  );

  server.tool(
    "get_pacsun_store",
    `One store as its page shows it on ${SITE} Returns store, currency (USD), store_id, name, title, slug, url, address, city, state, postal_code, country, phone, latitude, longitude, in_store_pickup (the page's own in-store pickup line), hours [{day, hours}], notes. phone is the store's published phone; hours are the weekly hours as shown (holiday hours can differ). A dead slug is a charged 404. ${ONE}`,
    {
      slug: z.string().min(5).max(130).optional()
        .describe("A store's slug (stores[].slug of get_pacsun_stores), ending in its store number, e.g. fashion-island-newport-beach-ca-1237. Send slug or url, not both."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a store link, e.g. https://www.pacsun.com/store/fashion-island-newport-beach-ca-1237."),
      country,
    },
    post("store"),
  );

  server.tool(
    "get_pacsun_suggestions",
    `The search box's own suggestions, in its order, on ${SITE} Returns ${ECHO}, query, count, terms [{term, query}] (send query to search_pacsun), products [{${ITEM}}] (send pid to get_pacsun_product), notes. ${PRICES} ${LIKES} ${ONE}`,
    {
      query: z.string().min(1).max(60).describe("What has been typed so far, e.g. jean. Required."),
      country,
    },
    post("suggestions"),
  );
}
