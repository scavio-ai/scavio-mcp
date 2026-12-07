import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/tackledirect.ts: TackleDirect (tackledirect.com, one US store), US only, USD. 1 credit
// per tool. Rules the backend enforces and zod here does not: search needs query or filters (filters alone browse the
// store); product needs exactly one of url or sku; product_group and reviews take url only. filters are {facet param:
// value or [values] or {low, high}}, params as an answer's facets[].param gives them (e.g. manufacturer, nt_tackle_type,
// nt_item_availability), at most 10 params and 20 values each, values the plain text facets[].options[].value shows.
// The range facets (ss_price, pd_rating, item_on_sale_percent) take one range: "low-high" with * for an open end, or
// {low, high}. Items on sale and closeouts are search filters; there is no category endpoint. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "most_popular", "highest_rated", "best_selling", "newest", "price_asc", "price_desc"] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "TackleDirect (tackledirect.com, one US store; prices in USD).";
const ECHO = "store, country (us), currency (USD)";
const ANON =
  "Anonymous view only: items the site sells to its members only are not offered, and no member price is ever returned. The site publishes no unit counts.";
const ITEM =
  "sku, product_id, name, brand, url, image, price, msrp, price_from, price_to, on_sale, sale_percent_off, stock_code, stock_text, free_shipping, new, rating, has_options, child_skus, offers, labels, date_added";
const GRID_PRICES =
  "Prices are as shown by TackleDirect: price is the grid's Our Price, msrp the struck-through MSRP it shows above that price, price_from and price_to the range it shows for a page whose models differ in price (price is then null). on_sale, new and free_shipping are the site's own flags; sale_percent_off is the site's own sale percent figure for the item, never computed by Scavio; labels are the site's own tags (such as Best Sellers). stock_code and stock_text are the site's own stock code and words: 1 In-Stock (at TackleDirect), 2 Available (at its vendors), 3 Pre-Order; 0 shows no status.";
const SLOW =
  "This page can take 20 to 60 s: allow a client timeout of 180 s. An attempt that fails at the source is retried once by Scavio, then answered as an unbilled 502.";

const country = z.enum(["us"]).optional()
  .describe("us (default): TackleDirect (tackledirect.com, one US store), prices in USD. No other market is offered.");
const filterText = z.string().min(1).max(120);
const filterRange = z.object({
  low: z.union([z.string(), z.number()]).optional(),
  high: z.union([z.string(), z.number()]).optional(),
});
const filterValue = z.union([filterText, z.array(filterText).min(1).max(20), filterRange]);
const pageUrl = z.string().min(6).max(600)
  .describe("A product link (items[].url of search_tackledirect), or its path, e.g. https://www.tackledirect.com/penn-ally-ii-boat-conventional-rods.html.");

export function registerTackledirectTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/tackledirect/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_tackledirect",
    `Keyword search, or a browse of the whole store by filters, on ${SITE} 50 items a page up to page 200 (the first page shows 49 items: its 50th slot is the site's own banner), the site's seven sorts and its own filters with counts. Returns ${ECHO}, query, sort, page, page_size (50), total, total_pages, has_more, count, redirected_to (the page the site's search box sends these keywords to, when it does), corrected_query, did_you_mean, filters [{param, values}], applied_filters [{param, value, label}], items [{${ITEM}}], facets [{param, label, type, multiple, options [{value, label, count, selected}]}], sorts [{sort, label, selected}], notes. total is the site's own count. ${GRID_PRICES} Items on sale and closeouts are search filters (e.g. {"nt_item_availability": "On Sale"} or "Closeout"); there is no category endpoint. has_options marks a page for several models: send its url to get_tackledirect_product_group for each model's price and availability (child_skus are its models' SKUs). Send a url or sku to get_tackledirect_product, a url to get_tackledirect_reviews. ${ANON} Usually answers in 1 to 5 s. ${ONE}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Keywords, e.g. gamakatsu octopus hook. Optional when filters are sent (a browse of the whole store by filters)."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default), most_popular, highest_rated, best_selling, newest, price_asc or price_desc (the site's own sorts)."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page, 1-200, 50 items a page (default 1). A page past the last answers an empty page with a note."),
      filters: z.record(z.string(), filterValue).optional()
        .describe('The site\'s own filters: an answer\'s facets[].param (e.g. manufacturer, nt_tackle_type, nt_item_availability, nt_target_species, ss_price) to one facets[].options[].value or an array of up to 20 values, at most 10 params, e.g. {"manufacturer": ["St. Croix"]} or {"nt_item_availability": "On Sale"}. Values are the plain text options[].value shows; several values of one facet match any of them. The range facets (ss_price for price, pd_rating for rating, item_on_sale_percent for sale percent off) take one range: "10-24.99" with * for an open end, or {"low": 10, "high": 24.99}. A value the site does not apply is reported in notes.'),
      country,
    },
    post("search"),
  );

  server.tool(
    "get_tackledirect_product",
    `One product as its page shows it on ${SITE} by link or SKU. Returns ${ECHO}, requested, name, brand, url, product_id, sku, upc, mpn, gtin, item_type (product or group), price, price_text, price_label, was_price, was_price_text, percent_off_text, msrp, msrp_text, you_save_text, price_hidden, call_for_price_message, in_stock, purchasable, purchasing_message, stock_message, availability, rating, rating_count, review_family, prop65_warning, breadcrumbs [{name, url}], notes. Prices are as shown by TackleDirect: price and price_text its shown price with price_label its own word (Now), was_price its Was price, percent_off_text its own % Off text, msrp its MSRP and you_save_text its You save text, each only when the page shows it; Scavio computes no saving. A price the page does not show (a group page, a call-for-price item: price_hidden) leaves every price field null. in_stock and purchasable are the page's own flags. No image field: use items[].image of search_tackledirect. A group page (item_type group) shows no price of its own: send its url to get_tackledirect_product_group. An unknown link or SKU is a charged 404. ${ANON} Usually answers in 1 to 5 s. ${ONE}`,
    {
      url: pageUrl.optional(),
      sku: z.string().min(2).max(40).optional()
        .describe("Or a SKU as the site writes it (items[].sku or child_skus of search_tackledirect), e.g. OTI-5106-10: the page the site's own search box opens for it. Send url or sku, not both."),
      country,
    },
    post("product"),
  );

  server.tool(
    "get_tackledirect_product_group",
    `The models a page for several models offers (rods in several lengths and powers, line in several tests) on ${SITE} Returns ${ECHO}, requested, name, brand, url, mpn, image, count, children [{sku, name, url, price, currency, availability, in_stock, image}], notes. children come from the page's own product data: SKU, name, link, price and availability as the page gives them (availability is the page's own code: InStock, OutOfStock, PreOrder and so on). Prices are as shown by TackleDirect; send a child's url to get_tackledirect_product for its Was and MSRP prices and flags. An unknown link is a charged 404. ${ANON} ${SLOW} ${ONE}`,
    { url: pageUrl, country },
    post("product-group"),
  );

  server.tool(
    "get_tackledirect_reviews",
    `A product's review rollup and the reviews its page shows on ${SITE} up to the first 10, in the page's own order; later reviews are not offered (no paging). Returns ${ECHO}, requested, name, review_family, rating, review_count, rating_breakdown [{stars, percent_text, count}], recommend_percent_text, count, reviews [{rating, title, text, date, verified_buyer, pros, cons}], notes. verified_buyer is the site's own Verified Buyer badge; pros and cons are the reviewer's own. Reviews are filed per product family (review_family): models of one family share them. Reviewer names and locations are never returned. Ratings and texts are as shown by TackleDirect. Usually answers in 10 to 20 s. An unknown link is a charged 404. ${ONE}`,
    { url: pageUrl, country },
    post("reviews"),
  );

  server.tool(
    "get_tackledirect_suggestions",
    `The searches the site's search box suggests for a few letters, in its own order (its completion first), on ${SITE} Returns ${ECHO}, query, count, suggestions (send one as query to search_tackledirect), notes. Usually answers in 1 to 5 s. ${ONE}`,
    {
      query: z.string().min(2).max(60).describe("The letters typed into the site's search box, at least 2, e.g. penn re. Required."),
      country,
    },
    post("suggestions"),
  );
}
