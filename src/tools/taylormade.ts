import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/taylormade.ts: TaylorMade (taylormadegolf.com and its UK store). 1 credit per call on
// every tool and market. Search, category and product are offered in us (USD) and gb (GBP); reviews and suggestions on
// the US store only, so those tools take no country. Rules the backend enforces and zod here does not: category needs
// exactly one of path or url; product and reviews need pid or url; a link must be on a TaylorMade store and match
// country; filters take at most 6 facet ids, up to 10 values each, and never the price facet (min_price / max_price).
// Every tool usually takes 5 to 70 s, up to about 180 s with a retry. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "TaylorMade's own online store (taylormadegolf.com and taylormadegolf.co.uk)";
const US_SITE = "TaylorMade's own US online store (taylormadegolf.com)";
const MARKETS = "us (default: taylormadegolf.com, USD) or gb (taylormadegolf.co.uk, GBP); each is the store's own catalog and prices";
const PRICES =
  "Prices are as shown by TaylorMade in the store's currency: price is what it sells at today, list_price the struck price shown next to it (null when none is shown), price_text and list_price_text the texts as written. An item whose price the store does not show on the page (e.g. See Price in Cart) has null prices, price_hidden true and the store's words in price_message; member_price_shown marks a separate price for signed-in members, which is never returned. Scavio computes no saving.";
const PRICE_FIELDS = "price, price_max, price_text, list_price, list_price_text, price_hidden, price_message, member_price_shown";
const GRID_RETURNS = `sort, site_sort, page, page_size, total, has_more, count, filters, min_price, max_price, items [{pid, name, url, ${PRICE_FIELDS}, badges, promotions, colors [{value, name}]}], facets [{id, name, options [{value, label, selected, min_price, max_price}]}], sorts, notes`;
const GROUP = "An item without a price can be a page that groups several products. Lists show no stock or ratings: call get_taylormade_product.";
const TIME = "Usually 5 to 70 s, up to about 180 s with a retry: allow a client timeout of 180 s.";

const country = z.enum(["us", "gb"]).optional().describe(`The store: ${MARKETS}. Other TaylorMade stores are not offered.`);
const filterValue = z.union([z.string().min(1).max(120), z.number()]);
const grid = {
  sort: z.enum(["price_asc", "price_desc"]).optional().describe("price_asc or price_desc. Omit for the site's own order."),
  page: z.number().int().min(1).max(60).optional()
    .describe("Page, 1-60, 24 items a page, the site's own page size (default 1)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value as returned, or an array of them, e.g. {"tm_player_type": "Game Improvement"} or {"tm_enrich_hand": "Left"}. At most 6 filters; each list offers its own. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(100000000).optional()
    .describe("Lowest price in the store's currency (the price facet's options carry min_price / max_price)."),
  max_price: z.number().min(0).max(100000000).optional().describe("Highest price in the store's currency."),
};
const pid = z.string().min(2).max(61).optional()
  .describe("A product id: items[].pid of search_taylormade or get_taylormade_category, or the id that ends a product link, e.g. DW-TC416. Send pid or url.");

export function registerTaylormadeTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/taylormade/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_taylormade",
    `The results of the search box of ${SITE} for the words typed: 24 items a page with the site's total, its own filters (price band, color, size and more; no count per option) and its price sorts. TaylorMade answers some words (e.g. tp5 or headcover) with one of its own pages: landing_url names it and its items are returned; with a sort, filter, price band or later page such a search is a charged 404 that names the page to send to get_taylormade_category. Markets: ${MARKETS}. Returns store, country, language, currency, query, landing_url, ${GRID_RETURNS}. ${GROUP} ${PRICES} ${TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. spider putter. Required."),
      ...grid,
      country,
    },
    post("search"),
  );

  server.tool(
    "get_taylormade_category",
    `One category page of ${SITE} (e.g. /drivers/, /irons/ or /putters/, as breadcrumbs link them): 24 items a page with the site's total, its filters (family, player type, hand, flex, price band, sale and more; no count per option) and its price sorts. Markets: ${MARKETS}. Returns store, country, language, currency, path, url, title, ${GRID_RETURNS}. ${GROUP} ${PRICES} A path without a product list is a charged 404. ${TIME} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A category path as breadcrumbs and the site's menu link it, e.g. /irons/, /putters/ or /balls-core/. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on a TaylorMade store, such as landing_url of search_taylormade (its store picks the market)."),
      ...grid,
      country,
    },
    post("category"),
  );

  server.tool(
    "get_taylormade_product",
    `One product as its page on ${SITE} gives it: price and struck price, the site's stock text and flag as the page opens, its stock choices (hand, shaft, flex, loft, color, size) with the site's own selectable flags, the custom-build choices with the upcharge shown next to each (e.g. 420 and "+$420.00" for a shaft), badges, loyalty points and the rating line (US store). Upcharges are returned as shown and never added into a price; custom_options is empty for a product without them, and can be empty when the page had not finished loading them. No unit counts, stock per variant or store stock. Markets: ${MARKETS}. Returns store, country, language, currency, requested, redirected, pid, master_id, name, brand, url, ${PRICE_FIELDS}, availability, available, badges, loyalty_points, breadcrumbs [{name, url}], options [{id, name, values [{value, name, selected, selectable}]}], custom_options [{name, values [{name, upcharge, upcharge_text}]}], rating {average, count}, notes. ${PRICES} A product the store does not offer is a charged 404. ${TIME} ${ONE}`,
    {
      pid,
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a TaylorMade store (its store picks the market)."),
      country,
    },
    post("product"),
  );

  server.tool(
    "get_taylormade_reviews",
    `The first 8 reviews of a product on ${US_SITE}, in the site's order, with the site's own totals: total ratings, listed reviews, average, rating distribution and recommendation counts. Later pages of reviews are not available. Reviewer names, nicknames, ids and locations are never returned. US store only. Returns store, country, language, currency, requested, count, name, review_product_id, total_reviews, listed_reviews, average_rating, rating_distribution, recommended_count, not_recommended_count, reviews [{id, rating, rating_max, title, text, submitted_at, recommended, product_reviewed, language, helpful_votes, unhelpful_votes, verified_purchaser, incentivized, syndicated, secondary_ratings, photo_count, brand_response {text, date}, pros, cons, loyalty_points_badge}], notes. loyalty_points_badge is the site's own badge on a review written for loyalty points. A product the store does not offer is a charged 404. ${TIME} ${ONE}`,
    {
      pid,
      url: z.string().min(20).max(1000).optional().describe("Or a product link on the US store."),
    },
    post("reviews"),
  );

  server.tool(
    "get_taylormade_suggestions",
    `What the search box of ${US_SITE} suggests for the words typed so far (at least 3 characters): up to 3 products with their ids, and the searches it proposes. The box shows no prices. US store only. Returns store, country, language, currency, query, count, product_count, term_count, products [{pid, name, url}], terms, notes. Send a pid to get_taylormade_product (some ids open a page that groups several products) or a term to search_taylormade. ${TIME} ${ONE}`,
    {
      query: z.string().min(3).max(100).describe("Words typed into the search box so far, at least 3 characters, e.g. putter. Required."),
    },
    post("suggestions"),
  );
}
