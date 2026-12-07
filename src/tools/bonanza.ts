import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/bonanza.ts: Bonanza (bonanza.com, one US fixed-price marketplace, prices in USD;
// no auctions). 1 credit per tool; get_bonanza_listing with include_description and get_bonanza_booth with
// include_profile read a second page and cost 2. Rules the backend enforces and zod here does not: listing needs one
// of listing_id or url (not both); with min_price, max_price, free_shipping or traits only page 1 exists (page 2+ is
// a 400, not charged). No zod `.default()`: the MCP SDK would post a defaulted field on every call. Values are as
// shown by Bonanza; sold results carry no sale date.

const CURRENCIES = ["USD", "CAD", "GBP", "EUR", "MXN", "AUD", "BRL", "INR"] as const;
const SORTS = ["relevance", "price_desc", "price_asc", "newest", "seller_rating"] as const;
const BOOTH_SORTS = ["popularity", "price_desc", "price_asc", "newest", "title", "sku"] as const;
const MAX_PAGE = 167;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Pages take 5-15 s; allow a client timeout of at least 180 s.";
const SITE = "Bonanza (bonanza.com, the US fixed-price marketplace; prices in USD as shown by Bonanza).";
const PRIVACY = "Sellers come by booth name and user id with Bonanza's own ratings, counts, badges and dates; never avatars, contact links, or buyer and reviewer names or ids; emails and phone numbers in free text are replaced by [removed].";
const ITEM = "listing_id (the input of get_bonanza_listing), url, title, price (USD as shown by Bonanza; null when another currency was asked; 0 as shown on a few cards such as listings priced per variation), converted_price {amount, currency} (Bonanza's own conversion), shipping {text, cost, free, calculated}, featured (a Featured row Bonanza places on top), has_variations, position, seller_user_id, bcredits_price (the price Bonanza says is possible with bCredits; USD only), image";
const LIST_OUT = `query, category_id, sort, currency {code, converted, rate_usd, note}, page, page_size (60), total (Bonanza's count), total_pages, first_page_only, has_more, count, featured_count, items [{${ITEM}}]`;
const PAGING = `60 listings a page plus Featured rows on top; Bonanza serves at most ${MAX_PAGE} pages. With min_price, max_price, free_shipping or traits Bonanza serves only page 1 (first_page_only true, has_more false); some categories also serve only page 1, and a later page then comes back empty with a note.`;
const NOT_BUILT = "Not available: sale dates and price history (Bonanza shows none), auctions (Bonanza has none), offers, cart and alerts.";

const currency = () =>
  z.enum(CURRENCIES).optional()
    .describe(`Display currency (default USD): ${CURRENCIES.join(", ")}. Bonanza lists in USD; another currency is Bonanza's own conversion at the rate it states (currency.rate_usd), returned as converted_price.`);
const query = (required = "Send query, category_id or both.") =>
  z.string().min(1).max(200).optional().describe(`Search keywords. ${required} Example: nintendo switch.`);
const categoryId = (description = "A category id from get_bonanza_categories (e.g. 1249 Video Games & Consoles).") =>
  z.string().regex(/^\d{1,9}$/).optional().describe(description);
const sort = () =>
  z.enum(SORTS).optional().describe("relevance (default), price_desc, price_asc, newest or seller_rating (Bonanza's five search sorts).");
const page = (description = `Page (1-${MAX_PAGE}), 60 listings each.`) =>
  z.number().int().min(1).max(MAX_PAGE).optional().describe(description);

const listFields = () => ({
  query: query(),
  category_id: categoryId(),
  sort: sort(),
  page: page(`Page (1-${MAX_PAGE}), 60 listings each. With a price, free_shipping or traits filter only page 1 exists.`),
  min_price: z.number().min(0).max(1_000_000).optional().describe("Lowest price, USD."),
  max_price: z.number().min(0).max(1_000_000).optional().describe("Highest price, USD."),
  free_shipping: z.boolean().optional().describe("true: only listings with free shipping."),
  traits: z.array(z.union([
    z.object({ trait_id: z.string().regex(/^\d{1,10}$/), value_id: z.string().regex(/^\d{1,12}$/) }),
    z.string().regex(/^\d{1,10}:\d{1,12}$/),
  ])).min(1).max(10).optional()
    .describe("Item-specific filters from get_bonanza_filters traits: {trait_id, value_id} or \"trait_id:value_id\", up to 10. Example: [\"96625:104750044\"]."),
  currency: currency(),
});

export function registerBonanzaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/bonanza/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_bonanza",
    `Search listings on ${SITE} By keyword and / or category; sorts: relevance, price_desc, price_asc, newest, seller_rating; filters: min_price / max_price, free_shipping, traits (item specifics from get_bonanza_filters). Returns ${LIST_OUT}. ${PAGING} ${NOT_BUILT} ${ONE}`,
    listFields(),
    post("search"),
  );

  server.tool(
    "get_bonanza_sold",
    `Listings Bonanza marks as sold within the last year (Bonanza's "Sold in last year" filter), by keyword and / or category, on ${SITE} Returns sold, sold_note, ${LIST_OUT}. price is the price shown on the sold result (the listing reads "Sold for"). Bonanza shows no sale date, so none is returned. Same sorts, filters and paging as search_bonanza. ${ONE}`,
    listFields(),
    post("sold"),
  );

  server.tool(
    "get_bonanza_filters",
    `The refinements Bonanza shows for a keyword and / or category, with listing counts: query, category_id, categories [{id, name, count, children [{id, name, count}]}], traits [{trait_id, name, values [{value_id, name, count}]}] (item specifics such as Condition, Brand, Platform, Color; the top values Bonanza lists), price_ranges [{label, min, max, count}] (USD). trait_id + value_id are the traits filter of search_bonanza, get_bonanza_sold and get_bonanza_deals. ${ONE}`,
    {
      query: query(),
      category_id: categoryId(),
    },
    post("filters"),
  );

  server.tool(
    "get_bonanza_listing",
    `One Bonanza listing by item number or link, available or sold: listing_id, url, title, status (available, sold), price (USD as shown by Bonanza), sold_price (a sold listing's "Sold for"), price_range (listings with variations), converted_price, condition, brand, quantity, stock_text, upc, mpn, category {id, name, path}, item_specifics, shipping {text, cost, currency, free, calculated, estimated_arrival, handling_time, handling_days_max, ships_from}, best_offer, offer_policy, return_policy, posted (as shown), ebay_price_stated_by_seller {amount, currency} (the price the seller states the item sells for on eBay, as Bonanza shows it; not checked by Bonanza or Scavio), bcredits_price, variations [{variation_id, name, price, was_price, quantity, discounted}], images, recent_views, catalog_product {id, name}, seller {booth, booth_url, booth_title, user_id, rating, transactions, badges}, currency. include_description adds description (plain text, at most 5,000 characters), description_truncated, description_status. ${PRIVACY} 1 credit, 2 with include_description. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.`,
    {
      listing_id: z.string().regex(/^\d{3,12}$/).optional()
        .describe("A Bonanza item number (items[].listing_id). Example: 776539556. Send listing_id or url, not both."),
      url: z.string().min(20).max(500).optional().describe("A bonanza.com listing link, instead of listing_id."),
      include_description: z.boolean().optional()
        .describe("true: also read the seller's description as plain text (one more page: 2 credits)."),
      currency: currency(),
    },
    post("listing"),
  );

  server.tool(
    "get_bonanza_categories",
    `Bonanza's category list: count (top-level categories), child_count, categories [{id, name, children [{id, name}]}]. ids are the category_id input of search_bonanza, get_bonanza_sold, get_bonanza_filters, get_bonanza_category and get_bonanza_deals; get_bonanza_filters gives counts and deeper levels. ${ONE}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_bonanza_category",
    `Listings in one Bonanza category (id from get_bonanza_categories) with sort and paging: ${LIST_OUT}. ${PAGING} ${ONE}`,
    {
      category_id: z.string().regex(/^\d{1,9}$/).describe("A category id from get_bonanza_categories. Example: 1249."),
      sort: sort(),
      page: page(),
      currency: currency(),
    },
    post("category"),
  );

  server.tool(
    "get_bonanza_booth",
    `A Bonanza seller's booth (store) and its listings, 24 a page: booth, booth_url, booth_title (custom store names only), user_id (the input of get_bonanza_seller_feedback), rating, feedback_count (as Bonanza shows it; it includes ratings imported from other marketplaces), top_rated, membership, sort, query, category_id, currency, page, page_size, total, total_pages, has_more, count, categories [{id, name}] (the booth's categories), items [{listing_id, url, title, price, converted_price, position, image}]. Search inside the booth with query, narrow with category_id; sorts: popularity (default), price_desc, price_asc, newest, title, sku. include_profile adds profile {joined, last_active, rating, feedback_count, top_rated, membership, profile_badges, about (emails and phones replaced by [removed]), booth_item_count} and profile_status. An unknown booth is a charged 404. ${PRIVACY} 1 credit, 2 with include_profile. Failed calls are not charged. Allow a client timeout of at least 180 s.`,
    {
      booth: z.string().min(1).max(200)
        .describe("A booth name as in bonanza.com/booths/<booth> (seller.booth of a listing), or that link. Example: RetroGamersUS."),
      sort: z.enum(BOOTH_SORTS).optional()
        .describe("popularity (default), price_desc, price_asc, newest, title or sku (the booth's own sorts)."),
      query: z.string().min(1).max(200).optional().describe("Search inside the booth. Example: zelda."),
      category_id: categoryId("Only this category inside the booth (categories[].id of the booth answer)."),
      page: z.number().int().min(1).max(500).optional().describe("Page (1-500), 24 listings each."),
      include_profile: z.boolean().optional()
        .describe("true: also read the seller's profile: joined, last active, badges, about text (one more page: 2 credits)."),
      currency: currency(),
    },
    post("booth"),
  );

  server.tool(
    "get_bonanza_seller_feedback",
    `A Bonanza user's feedback as Bonanza shows it: user_id, role, rating_filter, member_since, rating, feedback {all, on_bonanza, imported_from_other_sites} (Bonanza lets sellers import ratings from other marketplaces; the booth's feedback figure is all), stars {5..1} (counts), bonanza_transactions, badges, page, last_page, has_more, count, rows [{rating, text, left_by (buyer, seller), listing_id, item_title, date, seller_response}], about 20 rows a page. Filter with rating (1-5) and role. Buyer and reviewer names and ids are never returned; emails and phones in text are replaced by [removed]. An unknown user is a charged 404. ${ONE}`,
    {
      user_id: z.string().regex(/^\d{1,10}$/)
        .describe("A Bonanza user id (seller.user_id of get_bonanza_listing, user_id of get_bonanza_booth). Example: 32059770."),
      page: z.number().int().min(1).max(1000).optional().describe("Page (1-1000), about 20 rows each."),
      rating: z.number().int().min(1).max(5).optional().describe("Only rows with this many stars (1-5)."),
      role: z.enum(["all", "as_seller", "as_buyer"]).optional()
        .describe("all (default), as_seller (feedback received from buyers) or as_buyer (received from sellers)."),
    },
    post("seller-feedback"),
  );

  server.tool(
    "get_bonanza_suggestions",
    `What Bonanza's search box suggests for a partial term: term, count, terms (search suggestions), listings [{listing_id, title, price (USD), url}] (listings Bonanza suggests). ${ONE}`,
    {
      term: z.string().min(1).max(100).describe("What the shopper has typed so far. Example: kitchenaid."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_bonanza_deals",
    `Bonanza coupons. Without query or category_id: the coupons page (mode coupons): category_count, coupon_count, categories [{name, offer (e.g. "Save up to 20%"), coupon_count}], coupons [{coupon_id, discount (e.g. "10% off"), categories [{id, name}], booth, booth_url, booth_title, sample_listings [{listing_id, title, price}], more_listings}] (the coupons Bonanza features). With query and / or category_id: listings that have a seller coupon (mode coupon_listings): ${LIST_OUT}; same sorts, filters and paging as search_bonanza. ${ONE}`,
    { ...listFields(), query: query("Without query and category_id: the coupons page.") },
    post("deals"),
  );
}
