import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/hottopic.ts: Hot Topic and BoxLunch (hottopic.com and boxlunch.com, one company;
// brand = hottopic | boxlunch on every endpoint, ids are per brand). US store, USD. 1 credit per tool. Rules the
// backend enforces and zod here does not: product, store-stock and reviews need one of pid or url; category needs
// exactly one of path, url or category_id; stores and store-stock need zip or latitude + longitude (not both); filter
// names are per brand (brand on Hot Topic, silhouette on BoxLunch); at most 6 filters; min_price <= max_price. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const BRANDS = ["hottopic", "boxlunch"] as const;
const SORTS = ["featured", "best_sellers", "new_arrivals", "price_asc", "price_desc", "top_rated"] as const;
const MAX_PAGE = 500;
const MAX_PAGE_SIZE = 120;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE =
  "Hot Topic and BoxLunch (hottopic.com and boxlunch.com, one company): brand picks the store (hottopic default, boxlunch). US store, prices in USD; ids are per brand.";
const ECHO = "brand, brand_name, country (us), currency (USD)";
const PRICES =
  "price is as shown by Hot Topic / BoxLunch, was_price the struck list price shown next to it, price_is_from true for a \"From\" price (the lowest size); promotions are the site's own text and are never applied to a price.";
const ITEM = "pid, name, url, image, price, was_price, price_is_from, rating, promotions";
const GRID = `filters, clearance, min_price, max_price, store_id, sort, page, page_size, total, has_more, count, items [{${ITEM}}], facets [{name, label, options [{value, label}]}], price_ranges [{min, max, label}], notes`;
const STORE = "store_id, name, address {line1, line2, city, state, postal_code, country}, phone, latitude, longitude, distance_mi, hours [{days, hours}], url";

const brand = z.enum(BRANDS).optional()
  .describe("hottopic (default; hottopic.com) or boxlunch (boxlunch.com). Ids are per brand.");
const pid = z.string().regex(/^\d{8}$/).optional()
  .describe("An 8-digit product id: items[].pid of search_hottopic, a variants[].sku of get_hottopic_product, or the number in a product link (e.g. 36821215). Send pid or url.");
const productUrl = z.string().min(20).max(500).optional()
  .describe("Or a Hot Topic or BoxLunch product link, e.g. https://www.hottopic.com/product/funko-star-wars-pop-han-solo-vinyl-bobblehead/36821215.html (sets brand).");
const filterValue = z.union([
  z.string().min(1).max(80),
  z.number(),
  z.array(z.union([z.string().min(1).max(80), z.number()])).min(1).max(5),
]);
const zip = z.string().min(5).max(10).optional().describe("A 5-digit US ZIP code, e.g. 60601. Send zip or latitude + longitude.");
const latitude = z.number().min(-90).max(90).optional()
  .describe("Or a point: latitude with longitude (e.g. for Canadian Hot Topic stores).");
const longitude = z.number().min(-180).max(180).optional().describe("Longitude, with latitude.");

const gridFields = {
  brand,
  sort: z.enum(SORTS).optional()
    .describe(`The site's six sorts: ${SORTS.join(", ")}. Omitted: the site's default order. The site's price sort may not follow the promotional price.`),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe("Page, from 1."),
  page_size: z.number().int().min(1).max(MAX_PAGE_SIZE).optional()
    .describe(`Items per page, 1-${MAX_PAGE_SIZE} (default 20).`),
  filters: z.record(z.string(), filterValue).optional()
    .describe("Filters as name to value (or up to 5 values), at most 6: license, band, size, gender, product_type, color, rating, plus brand (Hot Topic) or silhouette (BoxLunch), e.g. {\"license\": \"Pokemon\"}. Values come from an answer's facets[].options[].value."),
  clearance: z.boolean().optional().describe("true: clearance items only."),
  min_price: z.number().min(0).max(10000).optional().describe("Minimum price in USD."),
  max_price: z.number().min(0).max(10000).optional().describe("Maximum price in USD."),
  store_id: z.string().regex(/^\d{4}$/).optional()
    .describe("Only items available for pickup at this store: a 4-digit stores[].store_id of the same brand (e.g. 0809)."),
};

export function registerHottopicTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/hottopic/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_hottopic",
    `Keyword search on ${SITE} Filters: license, band, size, gender, product type, color, rating, brand (Hot Topic) or silhouette (BoxLunch), clearance, min_price / max_price and store_id (pickup at a store); the site's six sorts; up to ${MAX_PAGE_SIZE} per page. Returns ${ECHO}, query, ${GRID}. ${PRICES} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. funko."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_hottopic_category",
    `The items of one category on ${SITE} (a path from get_hottopic_categories: departments, sale and clearance, license and band pages). Same filters and sorts as search_hottopic. Returns ${ECHO}, path, category_id, breadcrumbs [{name, url}], ${GRID}. ${PRICES} A path that is not a category is a charged 404. ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A category path from get_hottopic_categories, e.g. /toys-collectibles/funko/pop-vinyl/. Send exactly one of path, url or category_id."),
      url: z.string().min(20).max(500).optional()
        .describe("Or a category link, e.g. https://www.boxlunch.com/sale/shop-all-clearance/ (sets brand)."),
      category_id: z.string().min(1).max(80).optional().describe("Or a category id, e.g. funko-pop."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_hottopic_categories",
    `The site menu of ${SITE} Returns ${ECHO}, section_count, category_count, categories [{name, path, url, links [{name, path, url, heading}]}], notes. A path goes to get_hottopic_category. ${ONE}`,
    { brand },
    post("categories"),
  );

  server.tool(
    "get_hottopic_product",
    `One product (a master, a single item, or one variant by its sku) on ${SITE} Returns ${ECHO}, pid, master_id, product_type, name, url, product_brand, price, was_price, price_is_from, stock_status, available, availability, ship_to_me, ship_to_me_status, pre_order, ships_by (a pre-order's shipping window as shown), promotions [{text, detail}], rating, max_order_quantity, breadcrumbs, licenses, details, restrictions, options [{name, selected, values [{value, label, selectable, selected}]}], variant_count, variants [{sku, color, size, list_price, availability}], images, notes. ${PRICES} variants[].list_price is the price before promotions; send a variant sku as pid for its promotional price. A dead id is a charged 404. ${ONE}`,
    { pid, url: productUrl, brand },
    post("product"),
  );

  server.tool(
    "get_hottopic_suggestions",
    `The search box's suggestions on ${SITE} Returns ${ECHO}, query, count, found, suggestions [{text, in, search_query}], notes. ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. funk."),
      brand,
    },
    post("suggestions"),
  );

  server.tool(
    "get_hottopic_stores",
    `Stores of one brand near a US ZIP or a point, nearest first, on ${SITE} Hot Topic lists US and Canadian stores, BoxLunch US stores. Returns ${ECHO}, zip, latitude, longitude, radius_mi, count, stores [{${STORE}}], notes. Phones are the stores' business numbers. ${ONE}`,
    {
      zip,
      latitude,
      longitude,
      radius: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional()
        .describe("Miles: 25 (default), 50 or 100, the store finder's own choices."),
      brand,
    },
    post("stores"),
  );

  server.tool(
    "get_hottopic_store_stock",
    `In-store availability of one product at the brand's stores near a US ZIP or a point (radius 50 miles by default), as the product page's store panel shows it, on ${SITE} Returns ${ECHO}, pid, zip, latitude, longitude, radius_mi, count, counts {pickup_today, ship_to_store, unavailable}, stores [{${STORE}, availability (pickup_today, ship_to_store, unavailable), available, stock_level (In Stock or Low Stock), fulfillment, label, ready_time, presale, presale_ship_to_store, backorder, presale_text, curbside_text}], notes. No unit counts. For apparel send the variant sku of one size as pid. ${ONE}`,
    {
      pid,
      url: productUrl,
      zip,
      latitude,
      longitude,
      radius: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional()
        .describe("Miles: 50 (default), 25 or 100."),
      brand,
    },
    post("store-stock"),
  );

  server.tool(
    "get_hottopic_reviews",
    `The newest reviews (up to 8) of one product with its review statistics on ${SITE} Returns ${ECHO}, pid, review_product_id, total_reviews, text_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, secondary_ratings_averages, question_count, answer_count, style_numbers, count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photos, brand_response}], notes. No reviewer names, nicknames or locations. Slow: answers take 30 to 50 s; allow a client timeout of at least 120 s. A dead id is a charged 404. ${ONE}`,
    { pid, url: productUrl, brand },
    post("reviews"),
  );
}
