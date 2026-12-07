import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/quill.ts: Quill (quill.com, the US online office supply retailer), US only, USD,
// online only (no stores). 1 credit per tool. Rules the backend enforces and zod here does not: product and reviews need
// sku or url (if both, they must name the same item); category needs category or url (not both); filters are refinement
// tokens (<Facet>_<Value>, e.g. Brand_Hammermill) and at most 5. No zod `.default()`: the MCP SDK would post a defaulted
// field on every call.

const SORTS = ["best_match", "price_asc", "price_desc", "rating", "on_sale"] as const;
const REVIEW_SORTS = ["newest", "helpful", "rating_desc", "rating_asc"] as const;
const MAX_PAGE = 100;
const MAX_REVIEW_PAGE = 1000;
const MAX_FILTERS = 5;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Quill (quill.com, the US online office supply retailer), US only, prices in USD, online only (no stores).";
const PRICES =
  "Prices are Quill's online prices as its site shows them to a visitor who is not signed in (Rewards+ member prices and business account prices are not covered); was_price is the struck-through price and percent_off_text the percent-off flag, both as shown by Quill; Scavio computes no discount. unit is the selling unit as shown and unit_price_text the site's own per-unit price.";
const ITEM =
  "position, sku, item_number, name, url, image, price, price_text, was_price, was_price_text, percent_off_text, unit, unit_price_text, quantity_prices [{min_quantity, max_quantity, price}], min_quantity, quantity_multiple, price_in_cart, promo_labels, subscribe_save_text, delivery_text, availability, rating, review_count";
const LIST = `retailer, country, currency, page, page_size, total, total_pages, has_more, count, sort, sort_shown, filters_applied, items [{${ITEM}}], facets [{name, values [{label, count, filter, selected}]}] (send filter back in filters)`;
const SLOW = "Answers usually take 3 to 10 s, sometimes up to 60 s; allow a client timeout of 180 s.";

const sku = z.union([z.string().min(4).max(12), z.number().int().positive()]).optional()
  .describe("A Quill SKU: items[].sku of search_quill, get_quill_category or get_quill_deals (digits, the number before .html in a product link; send it as a string to keep leading zeros), e.g. 200885. Send sku or url.");
const itemUrl = z.string().min(10).max(600).optional()
  .describe("Or a quill.com product link (items[].url), e.g. https://www.quill.com/quill-brand-copy-paper/cbs/200885.html.");

const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE} (24 items per page, the site's own size).`),
  sort: z.enum(SORTS).optional()
    .describe("best_match (default), price_asc, price_desc, rating (highest rated) or on_sale: Quill's sort menu. sort_shown says what Quill applied."),
  filters: z.array(z.string().min(3).max(185)).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} refinements exactly as an earlier answer gives them in facets[].values[].filter (brand, category, delivery speed, price range, rating, product attributes), e.g. Brand_Hammermill, Delivery_Next day. One token per array item, sent unchanged: a token can contain commas and spaces (e.g. Number of Reams_8,400-Ream). Several narrow together.`),
};

export function registerQuillTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/quill/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_quill",
    `Quill's product search on ${SITE} Keywords, an item number or a model number, sorted (best match, price, rating, on sale), refined (brand, category, delivery speed, price range, product attributes) and paged (24 per page, pages up to ${MAX_PAGE}). Returns query, redirected_to_product {sku, url} (when Quill answers the search with one product page: send its sku to get_quill_product), redirected_to_category {path, url} (when it answers with a category page: these are that page's items), ${LIST}, notes. A search with no results is an empty answer, not an error. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(200)
        .describe("Keywords, a Quill item number or a model number, e.g. copy paper. Required."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_quill_category",
    `One Quill category listing (cbc, cbk, cbl, cbd) or department page (cbu) by path or link on ${SITE} sorted, refined and paged like search_quill (24 per page). A brand within a category is a filter (e.g. Brand_Hammermill). Returns category {type, id, name, path, url}, breadcrumbs [{name, url}], ${LIST}, categories [{type, id, name, count, url, path}] (the category links the page shows: sub-categories and shop-by links, with counts where shown; on a cbu department page, the department's own categories), notes. ${PRICES} An unknown category is a charged 404. ${SLOW} ${ONE}`,
    {
      category: z.string().min(5).max(300).optional()
        .describe('A Quill category as its links write it: "<slug>/<type>/<id>" (e.g. copy-paper/cbc/228, colored-copy-paper/cbk/120754, office-supplies/cbu/2) or "<type>/<id>" (e.g. cbc/228); type is cbc, cbk, cbl, cbd (category listings) or cbu (a department page). Paths come from categories[].path, a product\'s breadcrumbs or redirected_to_category. Send category or url.'),
      url: z.string().min(10).max(600).optional()
        .describe("Or a quill.com category link, e.g. https://www.quill.com/copy-paper/cbc/228.html."),
      ...listShape,
    },
    post("category"),
  );

  server.tool(
    "get_quill_deals",
    `Quill's Hot Deals page on ${SITE} The deals it shows first (up to 48), in the page's own order. Returns retailer, country, currency, page, page_size, total, count, items [{${ITEM}}], notes. price is the deal price as shown on Quill's Hot Deals page; it can differ from the price on the item's own page (get_quill_product). Quill changes the selection and the total from one request to the next. Further pages are not offered. ${PRICES} Takes no input. ${SLOW} ${ONE}`,
    {},
    post("deals"),
  );

  server.tool(
    "get_quill_product",
    `One Quill item by SKU or link on ${SITE} Returns retailer, country, currency, requested_sku, sku, item_number, model_number, brand, name, url, images, color, price, price_text, was_price, was_price_text, percent_off_text, unit, unit_price_text, unit_conversion, quantity_prices [{min_quantity, max_quantity, price}], min_quantity, quantity_multiple, price_in_cart, subscribe_save {label, price, price_text}, availability, delivery_estimate, free_shipping, shipping_transit_days {min, max}, returns {days, free}, rating, review_count, key_specs [{name, value}], description_bullets, specifications [{name, value}], compatible_printers [{brand, models}] (ink and toner), breadcrumbs [{name, url}], notes. ${PRICES} subscribe_save is the site's own subscribe + save offer as shown; delivery_estimate is the site's estimate for a visitor without a ZIP (delivery dates by ZIP are not offered; nor is question and answer text). Review text comes from get_quill_reviews. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    { sku, url: itemUrl },
    post("product"),
  );

  server.tool(
    "get_quill_reviews",
    `The reviews of one Quill item on ${SITE} 10 per page, sorted newest (default), helpful, rating_desc or rating_asc. Returns retailer, country, currency, sku, rating, review_count, rating_distribution [{stars, percent, count}], page, page_size, total_pages, has_more, sort, sort_shown (what Quill applied), count, reviews [{id, rating, title, text, date, verified_buyer, helpful_yes, helpful_no, photos}], notes. Reviews with a rating only have no title or text; verified_buyer and the helpful vote counts are the site's own. No reviewer names. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    {
      sku,
      url: itemUrl,
      page: z.number().int().min(1).max(MAX_REVIEW_PAGE).optional().describe(`Page, 1-${MAX_REVIEW_PAGE} (10 reviews per page).`),
      sort: z.enum(REVIEW_SORTS).optional()
        .describe("newest (default), helpful, rating_desc or rating_asc: the review list's sort menu."),
    },
    post("reviews"),
  );

  server.tool(
    "get_quill_suggestions",
    `What Quill's search box suggests for a text on ${SITE} Returns retailer, country, currency, query, count, keywords (send one to search_quill), products [{position, sku, name, url, image, price, price_text, was_price, was_price_text, quantity_prices}], notes. Either list can be empty. Prices as shown by Quill. ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(60).describe("The text typed into the search box, e.g. toner. Required."),
    },
    post("suggestions"),
  );
}
