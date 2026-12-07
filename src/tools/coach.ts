import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/coach.ts: Coach (brand coach, the default: coach.com in the US, Canada in English or
// French, Australia) and Kate Spade Outlet (brand katespadeoutlet: katespadeoutlet.com, US only). 1 credit per call for
// brand coach, 2 for brand katespadeoutlet, on every tool. Rules the backend enforces and zod here does not: country ca
// or au is offered for brand coach on search, product and inventory only (every other tool is US only); language fr
// needs country ca; category needs exactly one of path or url; product needs one of id or url; store stock takes start
// or page, not both, and start is a multiple of 5; stores radius is one of 10, 20, 50, 100, 250; category sorts other
// than relevance, price_asc and price_desc are katespadeoutlet only; a link must match brand. filters are
// {facets[].id: value or [values]}, values exactly as an answer returns them (a label is matched too), at most 10
// facets and 20 values each. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SEARCH_SORTS = ["relevance", "price_desc", "price_asc", "top_rated"] as const;
const CATEGORY_SORTS = ["relevance", "price_asc", "price_desc", "best_sellers", "top_rated", "almost_gone", "newest"] as const;
const REVIEW_SORTS = ["newest", "highest_rating", "lowest_rating"] as const;

const SITE = "Coach (brand coach: coach.com) or Kate Spade Outlet (brand katespadeoutlet: katespadeoutlet.com, the outlet store).";
const US = "US storefronts only.";
const CREDITS = "Credits: 1 per call for brand coach, 2 for brand katespadeoutlet. Failed calls and refused inputs are not charged; a not-found is charged.";
const FAST = "Usually answers in 2 to 9 s.";
const ECHO = "store, brand, country, language, currency";
const PRICES =
  "Prices are as shown by the brand's site: price is the price it sells at today, list_price the comparable price it shows beside it and discount_percent its own percentage (null when it shows none); Scavio computes no saving. A hidden comparable price leaves list_price and discount_percent null with comparable_price_hidden true. A member-only, early-access, employee or private-sale price is never returned as a price: every price field is null and member_flags carries the site's own flags. promotions are the site's own callouts as shown; a code or cart offer is never applied to a price.";
const ITEM =
  "product_id, style, vg_id, name, url, image, price, list_price, discount_percent, on_sale, comparable_price_hidden, member_only, member_flags, promotions, online_units, orderable, preorderable, rating, review_count, best_seller, new_arrival, top_rated, final_sale, clearance, is_set, colors [{vg_id, color_code, name, url, orderable}]";
const GRID = `sort, page, page_size, total, total_pages, has_more, count, title, breadcrumbs, applied_filters, filters, items [{${ITEM}}], facets [{id, name, options [{value, label, count}]}], price_range, sorts, notes. total is the site's own count of styles. online_units is the site's own exact online figure for the color shown; per color and size: get_coach_inventory. facets are the site's own filters with their counts (category, color, size, bag size, material, collection, discount, gender, as the page offers them). price_range is the price span of the items, information only: there is no price filter. Send product_id to get_coach_store_stock, vg_id to get_coach_product or get_coach_inventory`;

const brand = z.enum(["coach", "katespadeoutlet"]).optional()
  .describe("coach (default): coach.com, 1 credit per call. katespadeoutlet: katespadeoutlet.com, the Kate Spade outlet store (US only), 2 credits per call.");
const country = z.enum(["us", "ca", "au"]).optional()
  .describe("us (default, USD). Brand coach only: ca (Canada, CAD; language en or fr) or au (Australia, AUD).");
const language = z.enum(["en", "fr"]).optional()
  .describe("en (default) or fr (brand coach, country ca only).");
const usOnly = z.enum(["us"]).optional().describe("us (default): the US storefront, the only one offered here.");
const market = { brand, country, language };
const usMarket = { brand, country: usOnly };

const filterValue = z.union([z.string().min(1).max(200), z.number()]);
const filterValues = z.union([filterValue, z.array(filterValue).min(1).max(20)]);
const filters = z.record(z.string(), filterValues).optional()
  .describe('The site\'s own filters: an answer\'s facets[].id to one facets[].options[].value or an array of up to 20, at most 10 facets, as returned, e.g. {"colorVal": "Black"}, {"familyCollection": "New York"} or {"filterCategory": ["Bags", "Wallets and Wristlets"]}. Several values of one facet match any of them; a value sent as its label is matched to the site\'s own.');
const page = z.number().int().min(1).max(100).optional().describe("Page, 1-100 (default 1).");

export function registerCoachTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/coach/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_coach",
    `Keyword search on ${SITE} The site's own page size (16 on Coach; 8 or 16 on Kate Spade Outlet), its sorts (relevance, price high to low and low to high, top rated) and its own filters with counts. Brand coach also answers for Canada (en or fr, CAD) and Australia (AUD). Returns ${ECHO}, query, search_term, redirected_to (a keyword the site answers with a category page), ${GRID}. On search the site's facet counts count colors (a style in 4 colors counts 4) while total counts styles, so a filtered total can be below an option's count. ${PRICES} ${FAST} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. tabby or crossbody. Required."),
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default: the site's own order), price_desc, price_asc or top_rated."),
      page,
      filters,
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_coach_category",
    `The items of one category (/shop/<path>) on ${SITE} Up to 48 per page with the page's own sorts and filters. ${US} Returns ${ECHO}, path, url, ${GRID}. ${PRICES} ${FAST} ${CREDITS}`,
    {
      path: z.string().min(1).max(300).optional()
        .describe("A category's path as the site links it (/shop/<path>), e.g. women/handbags/shoulder-bags-hobos or sale/view-all (coach), deals/clearance or deals/todays-deal (katespadeoutlet); get_coach_categories lists them all. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.coach.com/shop/sale/view-all (its sort, page and filters are kept unless you send your own)."),
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("relevance (default: the page's own order), price_asc or price_desc; katespadeoutlet also best_sellers, top_rated, almost_gone and newest."),
      page,
      page_size: z.number().int().min(1).max(48).optional().describe("Items per page, 1 to 48 (default 48)."),
      filters,
      ...usMarket,
    },
    post("category"),
  );

  server.tool(
    "get_coach_categories",
    `The site's own navigation on ${SITE} Every category once, in the site's order. Returns ${ECHO}, count, categories [{id, name, parent_id, path, filters, url, sale}], notes. parent_id is null for a top-level menu; send path (with its filters, the site's own facet filters some menu links carry) to get_coach_category. ${US} ${FAST} ${CREDITS}`,
    { ...usMarket },
    post("categories"),
  );

  server.tool(
    "get_coach_product",
    `One product as its page gives it on ${SITE} Returns ${ECHO}, requested, style, name, brand_name, url, vg_id, color_code, color_name, price {price, list_price, discount_percent, on_sale, comparable_price_hidden, member_only}, online_units, online_units_for, orderable, availability, final_sale, clearance, member_flags, promotions, upc, rating, rating_count, review_count, material, style_group, category, breadcrumbs, details, sizes, images, colors [{vg_id, color_code, name, price, list_price, discount_percent, on_sale, comparable_price_hidden, member_only, orderable, availability, final_sale, member_flags}], variants [{variant_id, vg_id, color_code, size, upc, price, list_price, orderable, availability, pickup_in_store}], selected_variant, notes. price is the color shown; colors carries every color's price and variants every color and size with its UPC. online_units is the site's own exact figure for online_units_for (the color or size the page opened on); every color and size: get_coach_inventory. rating_count counts star ratings, review_count written reviews; reviews: get_coach_reviews with a upc. ${PRICES} An unknown id is a charged 404. Usually answers in 5 to 16 s. ${CREDITS}`,
    {
      id: z.string().min(3).max(40).optional()
        .describe("A product id as the site gives it: a color (CCX04-B4BAT; katespadeoutlet KP075-001), a style (CCX04) or a size's variant id (CGT55 BRB  7   D); items[].vg_id or items[].product_id of search_coach. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.coach.com/products/tabby-shoulder-bag-26/CCX04-B4BAT.html."),
      ...market,
    },
    post("product"),
  );

  server.tool(
    "get_coach_inventory",
    `The site's own exact online units of one color, of every color of its style and of every size of that color, on ${SITE} Returns ${ECHO}, requested, vg_id, online_units, orderable, preorderable, backorderable, in_stock_date, perpetual, colors [{vg_id, online_units, orderable, preorderable, backorderable, in_stock_date, perpetual}], sizes [{variant_id, size, online_units, orderable, preorderable, backorderable, in_stock_date, perpetual}], size_count, notes. Units are the site's own figures, never derived or totalled by Scavio; null means the site keeps no stock record for it (not stocked online). A style without sizes has one size row. Store units: get_coach_store_stock with a size's variant_id. An unknown color is a charged 404. ${FAST} ${CREDITS}`,
    {
      vg_id: z.string().min(3).max(40)
        .describe("A color's id STYLE-COLOR: items[].vg_id of search_coach or colors[].vg_id of get_coach_product, e.g. CCX04-B4BAT (katespadeoutlet KJ773-201). Required."),
      ...market,
    },
    post("inventory"),
  );

  server.tool(
    "get_coach_store_stock",
    `The site's own exact units of one variant at each store near a US ZIP code, 5 stores per page within the site's radius, on ${SITE} Returns ${ECHO}, product_id, zip, start, page, radius_miles, count, has_more, next_start, stores [{store_id, name, address1, address2, city, state, postal_code, country, phone, latitude, longitude, distance_miles, store_type, pickup_offered, hours [{days, hours}], status, units}], notes. units is the site's own exact figure at the store, never derived or totalled by Scavio; status is the store's own availability (IN_STOCK, LIMITED_INVENTORY or NOT_AVAILABLE). phone is the store's published phone; distance_miles is the site's own. Send next_start as start (or page + 1) for the next five. ${US} ${FAST} ${CREDITS}`,
    {
      product_id: z.string().min(3).max(40)
        .describe("One variant: items[].product_id of search_coach, or a size's variant_id (sizes[] of get_coach_inventory, variants[] of get_coach_product), e.g. CCX04 B4BAT or KP075 BLK. Required."),
      zip: z.string().min(5).max(10).describe("A 5-digit US ZIP code: the stores nearest it, e.g. 10001. Required."),
      start: z.number().int().min(0).max(200).optional()
        .describe("Stores to skip, a multiple of 5 (default 0): send next_start for the next five. Send start or page, not both."),
      page: z.number().int().min(1).max(41).optional().describe("Or a page of five stores (1 = the nearest five)."),
      ...usMarket,
    },
    post("store-stock"),
  );

  server.tool(
    "get_coach_stores",
    `The site's own store finder on ${SITE} Stores within a radius of a US ZIP code, in the finder's order. Returns ${ECHO}, zip, radius_miles, count, stores [{store_id, name, address1, address2, city, state, postal_code, phone, latitude, longitude, hours [{days, hours}]}], notes. phone is the store's published phone; hours are as the site lists them. Stock at these stores: get_coach_store_stock. ${US} ${FAST} ${CREDITS}`,
    {
      zip: z.string().min(5).max(10).describe("A 5-digit US ZIP code, e.g. 77056. Required."),
      radius: z.union([z.literal(10), z.literal(20), z.literal(50), z.literal(100), z.literal(250)]).optional()
        .describe("Miles: 10, 20, 50, 100 or 250 (default 100), the site's own choices."),
      ...usMarket,
    },
    post("stores"),
  );

  server.tool(
    "get_coach_reviews",
    `A style's reviews by UPC on ${SITE} Returns ${ECHO}, upc, sort, offset, limit, total, count, has_more, rating, review_count, rating_histogram [{stars, count}], histograms [{key, values [{label, count}]}], reviews [{id, headline, text, rating, date, recommended, bottom_line, incentivized, locale, properties [{key, values}], helpful_votes, not_helpful_votes, photo_count}], notes. Up to 100 per call with offset paging (the next page is offset + limit); any UPC of the style answers its reviews. histograms are the site's own review property tallies (such as Best Uses and Product Standouts). Reviewer names, ages, locations and profiles, photo links and the site's AI-written summary are never returned; photo_count counts a review's photos. A UPC without reviews answers total 0. ${US} ${FAST} ${CREDITS}`,
    {
      upc: z.string().min(11).max(14)
        .describe("A UPC of the style: upc or variants[].upc of get_coach_product, e.g. 198685389098. Required."),
      sort: z.enum(REVIEW_SORTS).optional().describe("newest (default), highest_rating or lowest_rating."),
      limit: z.number().int().min(1).max(100).optional().describe("Reviews per call, 1 to 100 (default 20)."),
      offset: z.number().int().min(0).max(10000).optional()
        .describe("How many reviews to skip (default 0): the next page is offset + limit."),
      ...usMarket,
    },
    post("reviews"),
  );

  server.tool(
    "get_coach_suggestions",
    `The site's own search suggestions as a shopper types on ${SITE} Returns ${ECHO}, query, count, products [{style, product_id, name, color, price, url, image}], categories [{text, count, url}], notes. price is the one the search box shows; category suggestions appear on some storefronts only. ${US} ${FAST} ${CREDITS}`,
    {
      query: z.string().min(1).max(60).describe("What a shopper has typed so far, e.g. wallet. Required."),
      ...usMarket,
    },
    post("suggestions"),
  );
}
