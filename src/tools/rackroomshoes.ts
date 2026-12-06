import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/rackroomshoes.ts: Rack Room Shoes (rackroomshoes.com, one US store shared with Off
// Broadway Shoe Warehouse), US only, USD. 1 credit per tool, except store stock by ZIP: ceil((stores checked + 1) / 5).
// Rules the backend enforces and zod here does not: category needs exactly one of code or url; product and reviews need
// code or url (if both, the same product); store_stock needs variant with exactly one of store or zip (max_stores only
// with zip); stores needs zip, or latitude and longitude (radius_miles only with the point); page is capped by page_size
// (34 pages of 30, 12 of 90: the site serves up to 1,000 items of a grid); filters are {facet name: value or [values]},
// names as an answer's facets[].name gives them (matched without regard to case, spaces, "-" or "_"), at most 8 names
// and 10 values each; a value is the plain text facets[].options[].value shows (e.g. Athletic & Sneakers, $20 - $29.99),
// a URL-encoded value accepted too, and may not contain ":" or "\" or start with "-". No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const SORTS = ["relevance", "new_arrivals", "top_rated", "brand_asc", "brand_desc", "price_asc", "price_desc"] as const;
const FACETS =
  "gender, brand, category, colorFamilies, sizeWomens, sizeMens, sizeGirlBaby, sizeGirlToddler, sizeGirlLittleKid, sizeGirlBigKid, sizeBoyBaby, sizeBoyToddler, sizeBoyLittleKid, sizeBoyBigKid, style, feature, width, availability, priceRange, rating, materials, heelHeightRange";
const MAX_PAGE = 34;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Rack Room Shoes (rackroomshoes.com, one US store shared with Off Broadway Shoe Warehouse), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  'price is the price as shown by Rack Room Shoes and compare_price the higher price it shows next to it (its was price) when it shows one; when the site shows "See Price in Cart" instead of a price, price and compare_price are null, price_visible is false and price_note carries the site\'s text. Scavio computes no saving.';
const TAGS =
  "on_sale, best_seller, new_arrival and online_only are the site's own tags of the item; rating is the item's star rating as the grid gives it (null when it has none); colors are the style's colors as the grid lists them (code: send it to get_rackroomshoes_product) and more_colors the count the grid does not list.";
const ITEM =
  "code, name, brand, url, price, compare_price, price_visible, price_note, rating, on_sale, best_seller, new_arrival, online_only, categories, colors [{code, colors, materials}], more_colors, image";
const GRID = `filters, sort, site_sort, page, site_page, page_size, total, total_exhaustive, total_pages, has_more, count, items [{${ITEM}}], applied_filters (what the site applied), facets [{name, multi_select, options [{value, count, selected}]}] (count is the site's own), sorts [{sort, label, selected}], notes. total is the site's own count and total_exhaustive its own flag for an exact count. The site serves up to 1,000 items of one grid (34 pages of 30, 12 of 90) even when total is higher: use filters or a sort to reach other items. The site's own search can add a filter of its own for a keyword (such as brand nike for nike): it shows in applied_filters with a note`;
const SLOW = "Page 1 in the default order answers within about 10 s; a later page, another sort or page size, or a filter takes about 12-20 s. Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional()
  .describe("us (default): Rack Room Shoes (rackroomshoes.com, one US store shared with Off Broadway Shoe Warehouse), prices in USD. No other market is offered.");
const filterText = z.string().min(1).max(120).regex(/^(?!\s*-)[^:\\]+$/, 'A filter value may not contain ":" or "\\" or start with "-": use facets[].options[].value.');
const filterValue = z.union([filterText, z.array(filterText).min(1).max(10)]);
const code = z.string().regex(/^\d{6}$/).optional()
  .describe("The product's 6-digit code (items[].code of a grid, or colors[].code), e.g. 402698. Send code or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.rackroomshoes.com/p/nike-womens-court-vision-low-sneaker/402698.");
const zip = z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/);

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), new_arrivals, top_rated, brand_asc, brand_desc, price_asc or price_desc (the site's seven sorts)."),
  page: z.number().int().min(1).max(MAX_PAGE).optional()
    .describe("Page, from 1: up to 34 with page_size 30, up to 12 with page_size 90 (the site serves up to 1,000 items of a grid)."),
  page_size: z.union([z.literal(30), z.literal(90)]).optional().describe("30 (default) or 90 items a page (the site's two page sizes)."),
  filters: z.record(z.string(), filterValue).optional()
    .describe(`The grid's own filters: an answer's facets[].name (${FACETS}) to one options[].value or an array of up to 10 values, at most 8 names, e.g. {"category": "Athletic & Sneakers", "sizeWomens": ["8", "8.5"]}. Each value is the plain text options[].value shows (e.g. Bootie & Ankle Boots, $20 - $29.99; a URL-encoded value is accepted too) and may not contain ":" or "\\" or start with "-". Several values of a multi_select facet match any of them; several values of a facet with multi_select false must all match (the site's own rule). The same value works on search, category, sale and brand.`),
};

export function registerRackroomshoesTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/rackroomshoes/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_rackroomshoes",
    `Keyword search on ${SITE} 30 or 90 items a page, the site's seven sorts, filters as facet names from an answer's facets. Returns ${ECHO}, query, landing_page, ${GRID}. ${PRICES} ${TAGS} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. boots. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_rackroomshoes_category",
    `The items of one category page (/cs/<code>) on ${SITE} Same filters, sorts and paging as search_rackroomshoes. Returns ${ECHO}, code, url, ${GRID}. ${PRICES} ${TAGS} A code without a page is a charged 404. ${SLOW} ${ONE}`,
    {
      code: z.string().min(1).max(100).optional()
        .describe("A category page's code as the site links it (/cs/<code>), e.g. womens, mens, kids or womens-boots. Send code or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.rackroomshoes.com/cs/womens (its own filters, page, page size and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_rackroomshoes_sale",
    `The items of the site's On Sale page (/cs/onsale: every item it tags as on sale) on ${SITE} Same filters, sorts and paging as search_rackroomshoes. Returns ${ECHO}, code, url, ${GRID}. ${PRICES} ${TAGS} ${SLOW} ${ONE}`,
    { ...gridFields },
    post("sale"),
  );

  server.tool(
    "get_rackroomshoes_brand",
    `The items of one brand page on ${SITE} Same filters, sorts and paging as search_rackroomshoes. Returns ${ECHO}, brand, code, url, ${GRID}. ${PRICES} ${TAGS} A brand without a page is a charged 404. ${SLOW} ${ONE}`,
    {
      brand: z.string().min(1).max(80)
        .describe("The brand page's code as the site links it (/cs/<code>), e.g. nike, crocs, dr.martens, heydude or timberland. A brand name is turned into the site's code (lower case, words joined, & as and). Required."),
      ...gridFields,
    },
    post("brand"),
  );

  server.tool(
    "get_rackroomshoes_product",
    `One product as its page shows it on ${SITE} Returns ${ECHO}, requested_code, code, name, brand, color_primary, color_secondary, url, price, compare_price, price_type, price_visible, price_note, min_price, max_price, pickup_available, ship_available, expedited_available, categories, features, image, sizes [{variant_code, size, width, size_conversion, upc, price, compare_price, price_visible, pickup_available, ship_available, expedited_available}], colors [{code, color_primary, color_secondary, url}], notes. ${PRICES} min_price and max_price are the lowest and highest size prices the site gives; price_type is the site's own label of the product price (FROM: the lowest size price). sizes are every size with its 12-digit variant_code (send it to get_rackroomshoes_store_stock), width, size_conversion (the site's own Men's / Women's conversion when it gives one), UPC, price, compare price and the site's own pickup, ship and expedited flags. colors are the style's other colors (code: send it here). Rack Room Shoes and Off Broadway Shoe Warehouse sell one catalog on this site: a product is not marked by banner. A dead code is a charged 404. ${ONE}`,
    { code, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_rackroomshoes_stores",
    `The store finder's stores near a US ZIP code or a point, nearest first, on ${SITE} Rack Room Shoes and Off Broadway Shoe Warehouse stores. Returns ${ECHO}, zip (or latitude, longitude, radius_miles), page, page_size, total, total_pages, has_more, count, stores [{store_number, name, banner, address, address2, city, state, postal_code, country, phone, latitude, longitude, distance_miles, distance_text, status, coming_soon, pickup_enabled, curbside_pickup, hours [{day, opens, closes, closed}], special_hours [{date, day, opens, closes, closed}]}], notes. banner is the store's sign (Rack Room Shoes or Off Broadway Shoe Warehouse); phone is the store's published phone; status is as the site gives it; special_hours is the site's own dated list (e.g. holiday hours). A ZIP search uses the store finder's own distance. Send store_number to get_rackroomshoes_store_stock. ${ONE}`,
    {
      zip: zip.optional().describe("A 5-digit US ZIP code, e.g. 27601: the stores near it. Send zip, or latitude and longitude."),
      latitude: z.number().min(17).max(72).optional().describe("Or a point in the US: latitude, with longitude."),
      longitude: z.number().min(-180).max(-60).optional().describe("Longitude, with latitude."),
      radius_miles: z.number().int().min(1).max(100).optional()
        .describe("With latitude and longitude: miles from the point, 1-100 (default 25). Not with zip."),
      page: z.number().int().min(1).max(50).optional().describe("Page, 1-50."),
      page_size: z.number().int().min(1).max(20).optional().describe("Stores a page, 1-20 (default 10)."),
      country,
    },
    post("stores"),
  );

  server.tool(
    "get_rackroomshoes_store_stock",
    `The site's own stock figure of one size at one store, or at the nearest stores to a US ZIP code, on ${SITE} Send variant with store, or variant with zip (and max_stores). Returns ${ECHO} (store is the store number sent, null for a ZIP), variant, zip, count, stores_in_stock (stores whose stock_level is above 0), stores [{store_number, name, banner, address, city, state, postal_code, phone, distance_miles, stock_level, status, pickup_enabled, value_rounded, fulfillment_type}], notes. stock_level and status are Rack Room Shoes' own figure and status exactly as given (status: inStock, lowStock or outOfStock as the site writes it), never derived or totalled by Scavio; value_rounded is the site's own flag for a rounded figure; phone is the store's published phone. The store is checked first: an unknown store is a charged 404, never a 0; an unknown variant is a charged 404. Credits: 1 for one store; by ZIP, ceil((stores checked + 1) / 5) (the default 4 stores = 1 credit, 5 = 2, 20 = 5). Allow a client timeout of 180 s. Failed calls and refused inputs are not charged.`,
    {
      variant: z.string().regex(/^\d{12}$/)
        .describe("A size's 12-digit code (sizes[].variant_code of get_rackroomshoes_product), e.g. 070724026983. Required."),
      store: z.string().regex(/^\s*\d{1,10}\s*$/).optional()
        .describe("One store's number (stores[].store_number of get_rackroomshoes_stores), e.g. 442: 1 credit. Send store or zip, not both."),
      zip: zip.optional().describe("Or a 5-digit US ZIP code, e.g. 27601: the size at the nearest stores."),
      max_stores: z.number().int().min(1).max(20).optional()
        .describe("With zip: how many of the nearest stores to check, 1-20 (default 4). Credits: ceil((stores checked + 1) / 5)."),
      country,
    },
    post("store-stock"),
  );

  server.tool(
    "get_rackroomshoes_reviews",
    `A product's review rollup and its first 10 reviews (the newest; the first page only, later pages are not offered) on ${SITE} Returns ${ECHO}, code, page_id, total, page_size, newest_first, rollup {average_rating, rating_count, review_count, recommended_ratio, rating_histogram, properties [{name, values [{label, count}]}]} (the pros, cons, best uses, sizing and width tallies as given; the rollup can span every color of the style), count, reviews [{review_id, rating, headline, comments, created_at, bottom_line, properties, verified_buyer, staff_reviewer, helpful_votes, not_helpful_votes, photo_count}], notes. Reviewer names, locations and self-descriptions are never returned. Ratings and texts are as shown by Rack Room Shoes. Reviews can take about 110 s: allow a client timeout of 180 s. ${ONE}`,
    { code, url: productUrl, country },
    post("reviews"),
  );
}
