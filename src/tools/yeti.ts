import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/yeti.ts: YETI (www.yeti.com and www.yeti.ca, the brand's own store). 1 credit per
// call on every tool and market. Search, category, product, variant and suggestions are offered in us (en or es) and
// ca (en or fr); reviews and stores are US only. Rules the backend enforces and zod here does not: the language must
// belong to the country (es on us, fr on ca); category needs exactly one of path or url; product and reviews need pid
// or url; variant needs variant_id alone, or master_id with color and / or size; stores takes store_id or url, not
// both; a link must be on www.yeti.com or www.yeti.ca and match country / language; filters take at most 6 facet ids,
// up to 10 values each, and the price band goes in min_price / max_price. Search and category usually take 2 to 25 s,
// up to about 95 s; reviews usually 20 to 75 s, up to about 180 s (allow 180 s for all three). No zod `.default()`:
// the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "YETI (www.yeti.com and www.yeti.ca, the brand's own store)";
const MARKETS = "us (default: www.yeti.com, USD) in language en (default) or es, or ca (www.yeti.ca, CAD) in language en or fr";
const PRICES =
  "Prices are as shown by YETI in the store's currency: price is the price it sells at today and list_price the struck list price it shows next to it (null when none is shown), with the site's promotion callouts and badges as written; Scavio computes no saving. A price the site writes as text (e.g. Starting at $270 for a set) is returned as written in price_text / starting_price.";
const ITEM =
  "pid, style_id, master_id, name, subline, color, url, image, price, price_max, list_price, price_text, starting_price, badges, promotions, customizable, colors [{color, name, selectable, note}]";
const GRID_RETURNS = `sort, site_sort, page, page_size, total, has_more, count, filters, min_price, max_price, items [{${ITEM}}], facets [{id, name, options [{value, count, selected, min_price, max_price}]}], sorts [{id, label}], notes`;
const GRID_SLOW =
  "Usually 2 to 25 s, up to about 95 s with a retry; allow up to 180 s. When the site does not answer, the call fails without a charge, and a later try usually works.";
const REVIEWS_SLOW =
  "Slow: usually 20 to 75 s, up to about 180 s with a retry; allow up to 180 s. When the site does not answer, the call fails without a charge, and a later try usually works.";
const PAGE_TIME = "Usually 3 to 20 s.";
const CALL_TIME = "Usually 1 to 10 s.";

const country = z.enum(["us", "ca"]).optional().describe(`The store: ${MARKETS}.`);
const language = z.enum(["en", "es", "fr"]).optional()
  .describe("en (default); es on us, fr on ca. A language the country does not offer is refused.");
const US_ONLY = {
  country: z.enum(["us"]).optional().describe("us (default): the US store, the only one offered here."),
  language: z.enum(["en"]).optional().describe("en (default): the only language offered here."),
};
const filterValue = z.union([z.string().min(1).max(120), z.number()]);
const grid = {
  sort: z.enum(["best_matches", "price_asc", "price_desc", "best_selling", "newest"]).optional()
    .describe("best_matches, price_asc, price_desc, best_selling or newest (omit for the site's own default order)."),
  page: z.number().int().min(1).max(60).optional()
    .describe("Page, 1-60, 32 items a page, the site's own page size (default 1)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value exactly as returned, or an array of them, e.g. {"productType": "Gift Sets"} or {"color": ["Navy", "Black"]}. At most 6 filters. A value the site does not have answers an empty list. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(100000).optional()
    .describe("Lowest price in the store's currency (the price facet's options carry min_price / max_price)."),
  max_price: z.number().min(0).max(100000).optional()
    .describe("Highest price in the store's currency."),
};

export function registerYetiTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/yeti/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_yeti",
    `The results of the search box of ${SITE} for the words typed: 32 items a page with the site's total, its own filters with counts (product type, product family, price band, size, color, features, collections and more) and its 5 sorts. Markets: ${MARKETS}; each answers in its own currency and language. Returns store, country, language, currency, query, ${GRID_RETURNS}. Send an item's pid to get_yeti_product for every color and size. ${PRICES} ${GRID_SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. tumbler. Required."),
      ...grid,
      country,
      language,
    },
    post("search"),
  );

  server.tool(
    "get_yeti_category",
    `One category page of ${SITE} (e.g. /coolers/hard-coolers or /bags/backpacks, as breadcrumbs link them): 32 items a page with the site's total, its filters with counts and its 5 sorts. Markets: ${MARKETS}; a /es or /fr path prefix also sets the language. Returns store, country, language, currency, path, url, ${GRID_RETURNS}. ${PRICES} A path the site does not have is a charged 404. ${GRID_SLOW} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A category path as breadcrumbs and the site's menu link it, e.g. /drinkware/tumblers or /fr/glacieres. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on www.yeti.com or www.yeti.ca (its store and language pick the market)."),
      ...grid,
      country,
      language,
    },
    post("category"),
  );

  server.tool(
    "get_yeti_product",
    `One product as its page on ${SITE} gives it: the variant shown with its price, list price and UPC (US store; null on www.yeti.ca), and every color and size the product comes in with the site's selectable flag and out-of-stock note. Markets: ${MARKETS}. Returns store, country, language, currency, requested, pid, sku, page_id, master_id, name, master_name, variation_name, subline, brand, upc, url, price, price_max, list_price, price_text, starting_price, availability, badges, promotions, breadcrumbs [{name, url}], features, options [{attribute, values [{value, name, selected, selectable, note, available_with}]}], images, combination_count, combinations [{color, size}], notes. For another color or size, call get_yeti_variant with master_id and the options' values. YETI shows no unit counts. ${PRICES} A product the site does not offer is a charged 404. ${PAGE_TIME} ${ONE}`,
    {
      pid: z.union([z.string().min(2).max(81), z.number()]).optional()
        .describe("A product id: items[].pid of search_yeti (the number in a product link, e.g. 21071503813) or a style id the site uses (e.g. rambler-30oz). Send pid or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on www.yeti.com or www.yeti.ca (its store and language pick the market)."),
      country,
      language,
    },
    post("product"),
  );

  server.tool(
    "get_yeti_variant",
    `One color and size of a product on ${SITE}, as its page shows it when that color and size are picked: price, list price, UPC and the site's own stock status and message (e.g. In Stock, Out of Stock, Custom Only), notify-me flag and order quantity limits. YETI shows no unit counts. Send variant_id, or master_id with color and / or size as get_yeti_product options list them. Markets: ${MARKETS}. Returns store, country, language, currency, requested, variant_id, product_type, master_id, name, master_name, variation_name, subline, upc, url, price, price_max, list_price, members_only, availability_status, availability_messages, in_stock_date, available, ready_to_order, custom_only, notify_me, end_of_life, min_order_quantity, max_order_quantity, badges, promotions, options [{attribute, label, selected, values [{value, name, selected, selectable, custom_only, limited_edition, available_with}]}], specs, images, notes. ${PRICES} An item sold to signed-in members only carries no price. A selection the site does not offer is a charged 404. ${CALL_TIME} ${ONE}`,
    {
      variant_id: z.union([z.string().min(6).max(20), z.number()]).optional()
        .describe("A variant number: pid of get_yeti_product, or items[].pid of search_yeti, e.g. 21071503808. Send it alone."),
      master_id: z.string().min(2).max(81).optional()
        .describe("Or the master id get_yeti_product gives (master_id), e.g. rambler, with color and / or size."),
      color: z.string().min(1).max(80).optional()
        .describe("A color as get_yeti_product options list it (options[].values[].value), e.g. black."),
      size: z.string().min(1).max(80).optional()
        .describe("A size as get_yeti_product options list it (options[].values[].value), e.g. 30-oz."),
      country,
      language,
    },
    post("variant"),
  );

  server.tool(
    "get_yeti_suggestions",
    `What the search box of ${SITE} suggests for the words typed so far: related searches, the number of results it shows and its top products with their ids. Markets: ${MARKETS}. Returns store, country, language, currency, query, count, term_count, product_count, result_count, terms, products [{pid, style_id, name, subline, url, image, badges, color_count}], notes. Suggested products carry no price on YETI: send a pid to get_yeti_product for it. ${CALL_TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the search box so far, e.g. rambler. Required."),
      country,
      language,
    },
    post("suggestions"),
  );

  server.tool(
    "get_yeti_reviews",
    `The newest reviews of a product on ${SITE}, up to 8 (the first page its product page shows), with the site's own totals: total ratings, listed reviews, average, rating distribution, recommendation counts and question and answer counts. Older reviews are not available. YETI pools reviews across a product family, so each review names the item it was written for (product_reviewed). Reviewer names, nicknames, ids and locations are never returned. US store only. Returns store, country, language, currency, requested, review_product_id, total_reviews, listed_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, secondary_ratings_averages, question_count, answer_count, count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, product_reviewed, language, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photo_count, brand_response {text, date}}], notes. ${REVIEWS_SLOW} ${ONE}`,
    {
      pid: z.union([z.string().min(2).max(81), z.number()]).optional()
        .describe("A product id: items[].pid of search_yeti or pid of get_yeti_product, e.g. 21071503813. Send pid or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on www.yeti.com."),
      ...US_ONLY,
    },
    post("reviews"),
  );

  server.tool(
    "get_yeti_stores",
    `YETI's own retail stores. Without store_id: the store list as www.yeti.com shows it, grouped as the site groups them (US stores and its international store in Calgary). With store_id: one store's address, published phone, weekly hours as written, parking note and coordinates. Independent dealers that also sell YETI are not listed, and store stock is not available. Returns store, count, stores [{store_id, name, group, url}], notes; or store, store_id, name, url, phone, address {street, city, region, postal_code, country}, address_text, hours [{day, hours}], parking, latitude, longitude, notes. ${PAGE_TIME} ${ONE}`,
    {
      store_id: z.string().min(3).max(81).optional()
        .describe("Omit for the store list; or one stores[].store_id of the list, e.g. houston-store, for that store's address, phone and hours. Send store_id or url, not both."),
      url: z.string().min(20).max(500).optional()
        .describe("Or a store page link, e.g. https://www.yeti.com/houston-store.html."),
      ...US_ONLY,
    },
    post("stores"),
  );
}
