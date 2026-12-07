import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/adidas.ts: adidas (adidas.com, the US store), US only, USD. 2 credits per tool.
// Rules the backend enforces and zod here does not: category needs exactly one of path or url; product and
// availability need one of article or url; stores needs exactly one of zip or latitude + longitude (together); zip must
// be a known US ZIP code. filters are {facets[].options[].param: value or [values]}, params and values exactly as an
// answer returns them (e.g. searchcolor, division, v_size_en_us, price_min, price_max), at most 10 params and 20 values
// each; several values of one facet match any of them. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["relevance", "price_asc", "price_desc", "newest", "top_sellers"] as const;
const REVIEW_SORTS = ["newest", "helpful"] as const;

const TWO = "2 credits. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "adidas (adidas.com, the US store; prices in USD).";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "Prices are as shown by adidas: price is the site's own standard (list) price and sale_price the price it sells at today (the same figure when the item is not on sale); sale_percentage is the site's own text. Scavio computes no saving. A member-only or app-only price is never returned as a price.";
const ITEM =
  "product_id, model_id, name, subtitle, url, image, price, sale_price, sale_percentage, badge, division, category, sport, rating, rating_count, orderable, preorderable, online_from, preview_to, flash_sale, personalizable, third_party_options, color_count, color_variations, available_sizes";
const GRID = `sort, page, page_size (48), total, total_pages, has_more, count, title, breadcrumbs, applied_filters [{param, value, label}], filters [{param, values}], items [{${ITEM}}], facets [{param, title, type, multiselect, options [{param, value, label, count, selected}]}], sorts [{sort, selected}], notes. total is the site's own count. product_id is the article number (send it to get_adidas_product or get_adidas_availability), model_id the model number (send it to get_adidas_reviews). facets are the site's own filters with their counts (gender, size, color, product type, sport, collection, price and more, as the page offers them); applied_filters are the filters the site applied (a keyword or category path can apply its own). badge, orderable, preorderable, flash_sale, online_from and preview_to are the site's own fields`;
const FAST = "Usually answers in 2 to 7 s.";

const country = z.enum(["us"]).optional()
  .describe("us (default): adidas.com, the US store, prices in USD. No other market is offered.");
const filterValue = z.union([z.string().min(1).max(200), z.number()]);
const filterValues = z.union([filterValue, z.array(filterValue).min(1).max(20)]);
const article = z.string().min(5).max(12).optional()
  .describe("The article number (items[].product_id of search_adidas, colors[].article of get_adidas_product), e.g. B75806. Send article or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.adidas.com/us/samba-og-shoes/B75806.html.");

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("relevance (default: the site's own order), price_asc, price_desc, newest or top_sellers."),
  page: z.number().int().min(1).max(100).optional()
    .describe("Page, 1-100, 48 items a page (default 1). A page past the last answers an empty page with a note."),
  filters: z.record(z.string(), filterValues).optional()
    .describe('The site\'s own filters: an answer\'s facets[].options[].param to one facets[].options[].value or an array of up to 20 values, at most 10 params, exactly as returned, e.g. {"searchcolor": "white"}, {"division": "shoes"} or {"price_max": "100"}. Several values of one facet match any of them. A value the site does not apply is reported in notes.'),
};

export function registerAdidasTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/adidas/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_adidas",
    `Keyword search on ${SITE} 48 items a page, the site's own order or one of its four sorts, and its own filters with counts. Returns ${ECHO}, query, search_term, search_pass (the keyword the site searched and its own match pass, as the site reports them), ${GRID}, query_suggestions. ${PRICES} Online units per size: get_adidas_availability. ${FAST} ${TWO}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. samba or running shorts. Required."),
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_adidas_category",
    `The items of one category page (/us/<path>) on ${SITE} Same 48 a page, sorts and filters as search_adidas. Returns ${ECHO}, path, url, ${GRID}. ${PRICES} A path that is not one of the site's category pages is a charged 404. ${FAST} ${TWO}`,
    {
      path: z.string().min(1).max(120).optional()
        .describe("A category page's path as the site links it (/us/<path>), e.g. women-running-shoes, samba or boys-youth-shoes. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.adidas.com/us/women-running-shoes (its sort, page and filters are kept unless you send your own)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_adidas_deals",
    `The site's own Sale page on ${SITE} every item adidas has on sale with its standard price, sale price and sale percentage as shown; same 48 a page, sorts and filters as search_adidas (e.g. division, sale percentage, color). Returns ${ECHO}, url, ${GRID}. ${PRICES} ${FAST} ${TWO}`,
    { ...gridFields },
    post("deals"),
  );

  server.tool(
    "get_adidas_product",
    `One article as the site gives it on ${SITE} Returns ${ECHO}, requested, article, model_number, base_model_number, name, subtitle, url, brand, color, search_color, gender, category, sport, franchise, product_line, product_type, fit, materials, closure, partners, breadcrumbs, current_price, standard_price, sale_price, discount_text, on_sale, outlet, other_price_types, badges, callouts [{title, text}], orderable, max_order_quantity, flash_sale, in_preview, waiting_room, special_launch, special_launch_type, member_flags, personalizable, third_party_options, highlights, images, variants [{sku, size, gtin}], colors [{article, name, color, search_color, url, image, standard_price}], notes. Prices are as shown by adidas: current_price the price the site sells at today, standard_price its standard (list) price, sale_price and discount_text its sale price and discount text when the item is on sale; on_sale and outlet are the site's own flags; Scavio computes no saving. A member-only or app-only price is never returned as a price: other_price_types names any other price type the site gives (no figure), member_flags carries the site's own member flags and callouts its own promo notes, as shown; when the site's current price differs from both its standard and sale price (for example a member price), current_price is null with a note. in_preview, waiting_room, special_launch and special_launch_type are the site's own launch flags. variants are every size with its SKU and GTIN; colors are the model's other colors with their standard price. Online units per size: get_adidas_availability; a store's units of one size: get_adidas_store_stock with the SKU; reviews: get_adidas_reviews with model_number. An unknown article is a charged 404. ${FAST} ${TWO}`,
    { article, url: productUrl, country },
    post("product"),
  );

  server.tool(
    "get_adidas_availability",
    `Online stock per size of one article on ${SITE} Returns ${ECHO}, requested, article, status, third_party_options, count, sizes [{sku, size, status, online_units, online_units_text, online_units_capped, third_party_options}], notes. status is the site's own status per size (IN_STOCK, NOT_AVAILABLE, ...). online_units is adidas' own online figure for the size, exact below 15. The site caps the figure at 15: a size at the cap is returned as online_units null, online_units_text "15+" and online_units_capped true (at least 15 units; never a plain 15, since adidas does not show the real number). Never derived or totalled by Scavio. third_party_options are the site's own extra checkout options for the size, as given. A store's exact units of one size: get_adidas_store_stock with the size's sku. An unknown article is a charged 404. ${FAST} ${TWO}`,
    { article, url: productUrl, country },
    post("availability"),
  );

  server.tool(
    "get_adidas_reviews",
    `A model's reviews on ${SITE} Returns ${ECHO}, model, sort, offset, limit, total, count, has_more, reviews [{id, title, text, rating, rating_range, recommended, date, date_text, locale, color, badges, incentivized, verified_purchaser, helpful_votes, unhelpful_votes, photo_count, response_count}], notes. Reviews are the site's own, newest or most helpful first, 1 to 10 per call with offset paging (the next page is offset + limit); total is the site's own count for the model and can include English reviews from the site's other storefronts (locale shows each review's storefront). badges are the site's own (incentivized and verified_purchaser read from them); helpful_votes and unhelpful_votes are its own counts; photo_count and response_count count the review's photos and brand responses (not returned). Reviewer names and the site's AI-written review summary are never returned. ${FAST} ${TWO}`,
    {
      model: z.string().min(3).max(16)
        .describe("The model number: items[].model_id of search_adidas or model_number of get_adidas_product, e.g. SAMBAU2312. Required."),
      sort: z.enum(REVIEW_SORTS).optional().describe("newest (default) or helpful."),
      limit: z.number().int().min(1).max(10).optional().describe("Reviews per call, 1 to 10 (default 10)."),
      offset: z.number().int().min(0).max(10000).optional()
        .describe("How many reviews to skip (default 0): the next page is offset + limit."),
      country,
    },
    post("reviews"),
  );

  server.tool(
    "get_adidas_stores",
    `adidas stores nearest a US ZIP code or a point, as the site's own store finder lists them, on ${SITE} Returns ${ECHO}, zip, latitude, longitude, total, count, stores [{store_id, name, street, city, phone, latitude, longitude, distance_km, features, hours [{day, opens, closes}]}], notes. Up to 20, nearest first: adidas stores of every kind the finder lists (Originals, Outlet, concept stores). phone is the store's published phone; hours are the weekly hours as the site lists them (24-hour times); distance_km is the site's own distance from the point asked; features are the site's own store features as given. With a zip, the point is the ZIP code's center. Send store_id to get_adidas_store_stock. ${FAST} ${TWO}`,
    {
      zip: z.string().min(5).max(10).optional()
        .describe("A 5-digit US ZIP code, e.g. 90012: stores nearest its center. Send zip or latitude + longitude."),
      latitude: z.number().min(-90).max(90).optional().describe("Or a point: latitude (with longitude)."),
      longitude: z.number().min(-180).max(180).optional().describe("Longitude (with latitude)."),
      country,
    },
    post("stores"),
  );

  server.tool(
    "get_adidas_store_stock",
    `adidas' own exact units of one size at one store on ${SITE} Returns ${ECHO}, store_id, sku, status, units, notes. units is adidas' own exact figure of the size's units at the store and status its own status (IN_STOCK, LOW_ON_STOCK, OUT_OF_STOCK, ...), exactly as the site gives them: never derived or totalled by Scavio. Store ids: get_adidas_stores; SKUs: get_adidas_availability or get_adidas_product. A store or SKU without a stock record is a charged 404. ${FAST} ${TWO}`,
    {
      store_id: z.string().min(6).max(12)
        .describe("An adidas store id (stores[].store_id of get_adidas_stores), e.g. 9990004026. Required."),
      sku: z.string().min(7).max(20)
        .describe("One size's SKU (sizes[].sku of get_adidas_availability or variants[].sku of get_adidas_product), e.g. B75806_590. Required."),
      country,
    },
    post("store-stock"),
  );
}
