import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/reverb.ts: Reverb (reverb.com, the music gear marketplace for guitars, pedals, synths
// and pro audio; new, used and vintage; one global store priced for the buyer's currency and shipping region). 1 credit
// per tool, except get_reverb_listing (2; 1 for a sold or ended listing), get_reverb_shop (2),
// get_reverb_seller_feedback (2) and get_reverb_product_reviews by slug or url (2; 1 by product_id). Rules the backend
// enforces and zod here does not: listing needs one of id or url; product, product listings, shop, shop listings and
// seller feedback need one of slug or url; product reviews needs one of product_id, slug or url; category goes with
// its product_type; filter tokens must be Reverb's own (unknown values are a 400, not charged). No zod `.default()`:
// the MCP SDK would post a defaulted field on every call. Price Guide values are Reverb's estimated value, as shown by
// Reverb, never Scavio's.

const CURRENCIES = ["USD", "GBP", "EUR", "JPY", "AUD", "CAD"] as const;
const LANGUAGES = ["en", "de", "fr", "es", "it", "ja"] as const;
const CONDITIONS = ["new", "used", "brand-new", "mint-inventory", "b-stock", "mint", "excellent", "very-good", "good", "fair", "poor", "non-functioning"];
const PG_CONDITIONS = ["mint", "excellent", "very-good", "good", "fair", "poor"] as const;

const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const SLOW = "Allow a client timeout of at least 180 s.";
const SITE = "Reverb (reverb.com, the music gear marketplace: guitars, pedals, synths, pro audio; new, used and vintage).";
const MARKET = "Prices, shipping and totals are Reverb's own, converted to currency for a buyer in shipping_region; currency, shipping_region and language are echoed.";
const CARD =
  "listing_id (the input of get_reverb_listing), title, url, make, model, finish, condition {slug, label}, state (live, ordered, sold_out, ended), status, listing_type, published_at, bumped (promoted by its seller), price, price_display, currency, original_price (on sale, as shown), price_ribbon, typical_new_price_display, reverb_estimate_middle (Reverb's own estimate, as shown by Reverb), shipping [{method, price, currency}], offers_enabled, inventory, product {product_id, slug}, categories, images";
const SHOP =
  "shop {shop_id, slug, country, business, preferred_seller, quick_shipper, quick_responder, feedback_count, rating_percent, return_policy; name, city and region only for business shops (Preferred Sellers and physical stores)}";
const PRIVACY =
  "Private sellers come by shop id and storefront slug only: their shop name, city and description, every avatar, banner and user id, and the names of feedback authors, recipients and reviewers are never returned.";
const PG = "Values are those Reverb's Price Guide shows: Reverb's estimated value, as shown by Reverb (not Scavio's), converted to currency.";

const market = {
  currency: z.enum(CURRENCIES).optional()
    .describe("Display currency: USD (default), GBP, EUR, JPY, AUD or CAD. Reverb converts each price to it."),
  shipping_region: z.string().min(2).max(6).optional()
    .describe("The buyer's country as a 2-letter code (US, GB, DE, JP, AU, CA ...); default US_CON (Continental U.S.). Shipping prices and totals are Reverb's for this country, and listings that do not ship there are left out. A multi-country region (EU, XX) is refused (400)."),
  language: z.enum(LANGUAGES).optional()
    .describe("en (default), de, fr, es, it or ja: translates Reverb's condition names and filter labels; listing titles stay as the seller wrote them."),
};
const page = (max: number, size: string) => z.number().int().min(1).max(max).optional().describe(`Page, 1-based, ${size}.`);
const intOrString = (description: string) => z.union([z.number().int().positive(), z.string().min(1).max(20)]).describe(description);
const strList = (description: string) =>
  z.union([z.string().min(1).max(400), z.array(z.string().min(1).max(200)).min(1).max(12)]).optional().describe(description);
const flag = (description: string) => z.boolean().optional().describe(description);
const productRef = {
  slug: z.string().min(1).max(200).optional()
    .describe("A Reverb product slug (product.slug, listings[].product.slug, products[].slug), e.g. boss-ds-1-distortion. Send slug or url."),
  url: z.string().min(10).max(400).optional().describe("A reverb.com/p/ product link, instead of slug."),
};
const shopRef = {
  slug: z.string().min(1).max(200).optional()
    .describe("A Reverb shop's storefront slug (shop.slug of a listing), e.g. vintage-king. Send slug or url."),
  url: z.string().min(10).max(400).optional().describe("A reverb.com/shop/ link, instead of slug."),
};
const pgId = intOrString("A Reverb Price Guide id (price_guide_ids[] of search_reverb_price_guide, get_reverb_product or get_reverb_listing), e.g. 881 (Boss DS-1).");
const pgConditions = z.array(z.enum(PG_CONDITIONS)).min(1).max(6).optional()
  .describe("Used conditions: mint, excellent, very-good, good, fair, poor (default mint, excellent, very-good, good, as Reverb's Price Guide shows).");
const pgCountry = z.string().length(2).optional()
  .describe("Seller country of the sales Reverb's Price Guide uses, 2-letter code (default US, where nearly all of its sales are).");

export function registerReverbTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/reverb/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_reverb",
    `Search the listings on ${SITE} Keywords (optional when a filter is sent) with sort (best_match, newest, price_low, price_high), condition, make, category, price, year, seller location, country of origin and Reverb's deal, shipping and offer filters, plus any filter token from facets. Returns currency, shipping_region, language, query, sort, applied, total, page, page_size (60), total_pages, has_more, count, listings [{position, ${CARD}, ${SHOP}}], facets (groups with values, counts and the filter token each sets: categories, condition, brand, price, decades, year, ships to, seller location, deals, show only, buying options, country of origin, traits per category), sorts. sold true lists listings Reverb shows as sold, with their list price as shown and no sale date (dated sales: get_reverb_price_guide_transactions). Up to 166 pages (about 9,960 results per search, as on Reverb). Promoted (bumped) rows are flagged and a page can hold more rows than the total suggests. ${MARKET} ${PRIVACY} ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(200).optional().describe("Search keywords, e.g. fender stratocaster. Optional when a filter is sent."),
      sort: z.enum(["best_match", "newest", "price_low", "price_high"]).optional()
        .describe("best_match (default), newest (recently listed), price_low or price_high."),
      condition: z.string().min(1).max(20).optional().describe(`One condition: ${CONDITIONS.join(", ")}.`),
      make: strList("Brand slugs (brands[].slug of get_reverb_brands, e.g. fender), up to 5: a list or a comma-separated string."),
      product_type: z.string().min(1).max(80).optional()
        .describe("A root category slug (categories[].slug of get_reverb_categories), e.g. electric-guitars."),
      category: z.string().min(1).max(80).optional()
        .describe("A subcategory slug (categories[].subcategories[].slug), e.g. solid-body; send it with its product_type."),
      price_min: z.number().min(0).max(10_000_000).optional().describe("Lowest price, in currency."),
      price_max: z.number().min(0).max(10_000_000).optional().describe("Highest price, in currency."),
      year_min: z.number().int().min(1800).max(2100).optional().describe("Earliest model year."),
      year_max: z.number().int().min(1800).max(2100).optional().describe("Latest model year."),
      item_region: z.string().min(2).max(6).optional().describe("Seller location: a 2-letter country code (or US_CON)."),
      country_of_origin: z.string().length(2).optional().describe("Where the item was made: a 2-letter country code."),
      deals: flag("true: Reverb's Deals and Steals."),
      on_sale: flag("true: listings on sale (original_price and price_ribbon as shown)."),
      free_shipping: flag("true: free shipping to the shipping region."),
      free_expedited_shipping: flag("true: free expedited shipping."),
      accepts_offers: flag("true: listings that accept offers."),
      local_pickup: flag("true: local pickup offered."),
      preferred_seller: flag("true: Reverb Preferred Sellers only."),
      handmade: flag("true: handmade items."),
      sold: flag("true: listings Reverb shows as sold (list price as shown, no sale date)."),
      filters: strList("Filter tokens exactly as facets[].values[].filter gives them (e.g. decades=1970s, trait_values=...), up to 12."),
      page: page(166, "60 listings each, up to 166 (about 9,960 results per search, as on Reverb)"),
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_reverb_listing",
    `One Reverb listing by id or link: listing_id, live, title, url, state, status, listing_type, make, model, finish, condition, published_at, offers_enabled, sold_as_is, inventory, max_buyer_quantity, description (the seller's text, e-mail addresses and phone numbers removed), specs, categories, breadcrumbs, signals, views, watchers, offers, product, price_guide_id (the input of get_reverb_price_guide), images, shop (${SHOP}, joined, on_vacation), price, price_display, currency, original_price, price_ribbon, reverb_estimate_middle, shipping, local_pickup. A sold or ended listing answers live false with its title, images and the catalog product Reverb now shows instead (no price; 1 credit). ${MARKET} ${PRIVACY} 2 credits (1 for a sold or ended listing). ${BILL} ${SLOW}`,
    {
      id: intOrString("A Reverb listing id (listings[].listing_id, the number in reverb.com/item/<id>-...), e.g. 92216326. Send id or url.").optional(),
      url: z.string().min(10).max(400).optional().describe("A reverb.com/item/ link, instead of id."),
      ...market,
    },
    post("listing"),
  );

  server.tool(
    "get_reverb_product",
    `One Reverb catalog product (its product page) by slug or link: requested_slug, product_id (the input of get_reverb_product_reviews), slug, title, url, brand, model, finishes, year, made_in, categories, breadcrumbs, specs, price_guide_ids [{price_guide_id, name}] (the input of the Price Guide tools), reviews {count, average_rating}, images. The product's listings with prices: get_reverb_product_listings. ${ONE} ${SLOW}`,
    productRef,
    post("product"),
  );

  server.tool(
    "get_reverb_product_listings",
    `Live listings of one Reverb catalog product (the product page's grid) by slug or link: currency, shipping_region, language, slug, condition, sort, total, condition_counts, page, page_size (30), has_more, count, listings [{position, ${CARD}, ${SHOP}}]. Condition all, new, used or one condition; sort default (Reverb's own order), price_low or price_high. ${MARKET} ${PRIVACY} ${ONE} ${SLOW}`,
    {
      ...productRef,
      condition: z.string().min(1).max(20).optional()
        .describe("all (default), new, used (used and B-Stock), or one condition (mint, excellent, very-good, good, fair, poor, b-stock ...)."),
      sort: z.enum(["default", "price_low", "price_high"]).optional().describe("default (Reverb's order), price_low or price_high."),
      page: page(332, "30 listings each"),
      ...market,
    },
    post("product-listings"),
  );

  server.tool(
    "search_reverb_price_guide",
    `Find Reverb catalog products by name for Reverb's Price Guide, most sold first (Reverb's order): currency, shipping_region, language, query, country, total, page, page_size, has_more, count, products [{position, product_id, slug, title, url, brand, finishes, price_guide_ids (the input of get_reverb_price_guide), image, estimated_value [{condition, low, high, currency}]}]. ${PG} ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(200).describe("Product name or model, e.g. boss ds-1."),
      page: page(1_000, "page_size products each"),
      page_size: z.number().int().min(1).max(24).optional().describe("Products per page, 1-24 (default 9)."),
      country: pgCountry,
      ...market,
    },
    post("price-guide-search"),
  );

  server.tool(
    "get_reverb_price_guide",
    `Reverb's estimated value for one Price Guide id, per used condition: currency, shipping_region, language, price_guide_id, country, estimates_shown (false when Reverb shows no estimate for the product), estimates [{condition, shown, low, middle, high, low_30_days_ago, middle_30_days_ago, high_30_days_ago, currency}]. ${PG} ${ONE} ${SLOW}`,
    { price_guide_id: pgId, conditions: pgConditions, country: pgCountry, ...market },
    post("price-guide"),
  );

  server.tool(
    "get_reverb_price_guide_transactions",
    `Completed sales in Reverb's Price Guide for one Price Guide id, newest first: currency, shipping_region, language, price_guide_id, conditions, country, since, total, page, page_size, has_more, count, transactions [{date, condition, price, price_display, currency, listing_id}]. The item price as Reverb's Price Guide shows it (shipping and tax excluded). Rows carry no buyer or seller. ${PG} ${ONE} ${SLOW}`,
    {
      price_guide_id: pgId,
      conditions: pgConditions,
      country: pgCountry,
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Only sales from this date (YYYY-MM-DD, from 2010-01-01)."),
      page: page(1_000, "page_size sales each"),
      page_size: z.number().int().min(1).max(50).optional().describe("Sales per page, 1-50 (default 20)."),
      ...market,
    },
    post("price-guide-transactions"),
  );

  server.tool(
    "get_reverb_price_guide_history",
    `Monthly sales of one Price Guide id as Reverb's Price Guide chart shows them: currency, shipping_region, language, price_guide_id, conditions, country, since, count, months [{month, sales, average_price, average_price_display, currency}] (months without sales are absent). ${PG} ${ONE} ${SLOW}`,
    {
      price_guide_id: pgId,
      conditions: pgConditions,
      country: pgCountry,
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
        .describe("First month (YYYY-MM-DD, from 2010-01-01; default the first day of the month two years ago)."),
      ...market,
    },
    post("price-guide-history"),
  );

  server.tool(
    "get_reverb_shop",
    `One Reverb shop by storefront slug or link: shop_id, slug, url, country, business, physical_store, preferred_seller, quick_shipper, quick_responder, on_vacation, feedback_count, rating_percent (Reverb's own figures), return_policy {new_days, used_days}, live_listings (live listings that ship to shipping_region); business shops also name, city, region and description. ${PRIVACY} 2 credits. ${BILL} ${SLOW}`,
    { ...shopRef, ...market },
    post("shop"),
  );

  server.tool(
    "get_reverb_shop_listings",
    `A Reverb shop's listings by storefront slug or link: currency, shipping_region, language, slug, status, total, page, page_size (45), has_more, count, listings [{position, ${CARD}}]. status live (default), sold (sold and ended) or all, as the shop page lists them; the sold view is Reverb's own mixed page, and sold rows carry the list price as shown and no sale date. ${MARKET} ${ONE} ${SLOW}`,
    {
      ...shopRef,
      status: z.enum(["live", "sold", "all"]).optional()
        .describe("live (default), sold (sold and ended) or all (live, sold and ended, as the shop page lists them with sold shown)."),
      page: page(221, "45 listings each"),
      ...market,
    },
    post("shop-listings"),
  );

  server.tool(
    "get_reverb_seller_feedback",
    `Feedback a Reverb shop's owner received, newest first, by storefront slug or link: slug, shop_id, type, rating_percent, feedback_count, total, page, page_size, has_more, count, feedback [{rating (1-5), message, date, item_title, received_as (seller or buyer)}]. Author and recipient names and the seller's replies are never returned; e-mail addresses and phone numbers in messages are removed. 2 credits. ${BILL} ${SLOW}`,
    {
      ...shopRef,
      type: z.enum(["all", "as_seller", "as_buyer"]).optional()
        .describe("all (default), as_seller or as_buyer: feedback the shop's owner received in that role."),
      page: page(1_000, "page_size entries each"),
      page_size: z.number().int().min(1).max(50).optional().describe("Entries per page, 1-50 (default 10)."),
    },
    post("seller-feedback"),
  );

  server.tool(
    "get_reverb_product_reviews",
    `Reviews of one Reverb catalog product by product_id, slug or link, 5 a page in Reverb's order: product_id, slug, verified_only, review_count, average_rating, ratings (distribution), total, page, page_size, has_more, count, reviews [{review_id, title, body, rating, date, helpful_votes, verified_purchase}]. Reviewer names and avatars are never returned. 1 credit by product_id, 2 by slug or url. ${BILL} ${SLOW}`,
    {
      product_id: intOrString("A Reverb product id (product_id of get_reverb_product, listings[].product.product_id), e.g. 61 (Boss DS-1). Send product_id, slug or url.").optional(),
      ...productRef,
      page: page(1_000, "5 reviews each"),
      verified_only: flag("true: only reviews Reverb marks as purchased on Reverb."),
    },
    post("product-reviews"),
  );

  server.tool(
    "get_reverb_suggestions",
    `The search suggestions Reverb shows for the start of a search: language, query, count, suggestions [{query, listing_ids}] (a few live listings Reverb pairs with each suggestion; the input of get_reverb_listing). ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(100).describe("The start of a search, as typed, e.g. fender jazz."),
      ...market,
    },
    post("suggestions"),
  );

  server.tool(
    "get_reverb_brands",
    `Reverb's brand directory, A to Z (about 995 makes): query, total, count, brands [{name, slug (the make filter of search_reverb), url}]. query filters by name or slug. ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(80).optional().describe("Brands whose name or slug contains this text, e.g. fender."),
    },
    post("brands"),
  );

  server.tool(
    "get_reverb_categories",
    `Reverb's category tree with live listing counts for the shipping region (counts depend on the region): currency, shipping_region, language, count, categories [{slug, name, count, filter, subcategories [{slug, name, count, filter}]}]. slug is the product_type (root) or category (subcategory) of search_reverb. ${ONE} ${SLOW}`,
    { ...market },
    post("categories"),
  );
}
