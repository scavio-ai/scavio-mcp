/**
 * The tool profile served at /chatgpt, the endpoint submitted to the ChatGPT /
 * Codex plugin directory.
 *
 * OpenAI's plugin guidelines differ from every other directory we list in, so
 * this profile reshapes the shared tools instead of forking them. The
 * guidelines it answers to (developers.openai.com/plugins/plugin-guidelines):
 *  - a narrow, fixed tool set (CHATGPT_TOOLS), not the per-connection platform
 *    allowlist: the guidelines reject plugins that are primarily unofficial
 *    connectors to third-party services;
 *  - no pricing in model-readable text, and no upgrade or top-up links in
 *    results (commerce rules), so descriptions are rewritten and the 402 text
 *    is replaced;
 *  - minimal inputs: raw location, coordinates, outbound webhooks, raw HTML and
 *    the 'ultra' mode (pages that block automated reads) are not exposed;
 *  - response minimization: billing counters, timings, request ids and job
 *    timestamps are stripped from results.
 *
 * Plugin 1.1 adds social, retail and real estate platforms
 * (CHATGPT_BROAD_PLATFORMS) on the same rules, minus tools that list or profile
 * private individuals in bulk.
 *
 * Everything here applies to /chatgpt only. /mcp and the REST API are unchanged.
 */
import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { INVALID_KEY_MESSAGE, OUT_OF_CREDITS_PREFIX } from "../lib/tool-error.js";
import { MOVED } from "../lib/previous-tools.js";
import { currentRequest } from "../lib/tool-registry.js";

/** The platform registrars the hand-written core draws from (keys of PLATFORMS in index.ts). */
export const CHATGPT_PLATFORMS = ["extract", "company", "google"] as const;

/**
 * Platforms added in plugin 1.1, in the owner's priority order (2026-11-17):
 * Google products, then every US retailer, then TikTok, YouTube, Instagram,
 * then real estate. ChatGPT stops exposing tools once tools/list gets too
 * large (measured: 568 tools / 964KB exposed only 3), and the guidelines forbid
 * a generic executor for the rest, so the list is cut at the measured budget,
 * from the end. Their tools keep their shared descriptions with pricing
 * clauses removed (scrubPricing), except the tools in BROAD_EXCLUDED.
 */
export const CHATGPT_BROAD_PLATFORMS = [
  // Google products beyond search, news, shopping and Maps (those are in CHATGPT_TOOLS)
  "googleplay", "googleads",
  // US retailers
  "amazon", "walmart", "target", "costco", "homedepot", "lowes", "bestbuy", "ebay", "kroger", "samsclub",
  "cvs", "walgreens", "wholefoods", "heb", "publix", "aldi", "dollargeneral", "sephora", "ulta", "macys",
  "nordstrom", "nordstromrack", "kohls", "jcpenney", "saks", "dicks", "footlocker", "fanatics", "chewy",
  "petsmart", "petco", "iherb", "menards", "harborfreight", "microcenter", "wayfair", "ashley", "tcgplayer",
  "mercari", "specs",
  // If room
  "tiktok", "youtube", "instagram",
  "zillow", "redfin", "realtor",
] as const;

/** Tools from the core registrars that are not served: a format variant of search_google. */
const CORE_EXCLUDED = new Set(["google_custom_search"]);

/**
 * Broad tools left out: follower, liker and retweeter lists and individuals'
 * stories, profiles and account region (bulk data about private people), raw
 * media stream URLs, a deprecated alias, the Home Depot tools added in
 * 0.91.0 (stores, availability, shipping and the Home Depot Canada only tools),
 * the Best Buy Canada only tool added in 0.92.0 and the Sephora Canada only
 * tools added in 0.93.0, kept out so the reviewed tool set does not change.
 */
const BROAD_EXCLUDED = new Set([
  "get_bestbuy_questions",
  "get_sephora_brand",
  "get_sephora_brands",
  "get_sephora_suggestions",
  "get_sephora_offers",
  "get_sephora_stores",
  "get_sephora_store",
  "get_home_depot_stores",
  "get_home_depot_availability",
  "get_home_depot_shipping",
  "get_home_depot_category",
  "get_home_depot_categories",
  "get_home_depot_stock",
  "get_home_depot_store",
  "get_home_depot_suggestions",
  "get_tiktok_user_followers",
  "get_tiktok_user_followings",
  "get_tiktok_user_region",
  "get_instagram_user_followers",
  "get_instagram_user_followings",
  "get_instagram_post_likers",
  "get_instagram_user_stories",
  "get_instagram_highlight_stories",
  "get_tweet_retweeters",
  "get_x_user_followers",
  "get_x_user_followings",
  "get_linkedin_person",
  "get_linkedin_person_about",
  "get_linkedin_person_posts",
  "get_youtube_streams",
  "get_youtube_metadata",
]);

/** A tool's own text and inputs for an app listing, in place of the shared ones. */
interface Definition {
  description: string;
  /** Inputs not offered, e.g. ids that only a tool outside the set returns. */
  hide?: string[];
  params?: Record<string, z.ZodType>;
}

const COSTCO_ITEM_ID = z.string().min(1).max(300).describe("Costco item number or product id, e.g. '100334960', or a costco.com product URL.");

const KROGER_BANNERS = ["kroger", "qfc", "fred_meyer", "jaycfoods"] as const;
const KROGER_BANNER_TEXT = "The store banner: kroger (kroger.com, default), qfc (QFC, qfc.com: Washington and Oregon), fred_meyer (Fred Meyer, fredmeyer.com: the Pacific Northwest and Alaska, grocery plus general merchandise, apparel and home) or jaycfoods (Jay C Food Stores, jaycfoods.com: southern Indiana).";
const krogerBanner = () => z.enum(KROGER_BANNERS).optional()
  .describe(`${KROGER_BANNER_TEXT} Defaults to kroger. Prices differ by banner and by store.`);
const krogerStoreBanner = () => z.enum(KROGER_BANNERS).optional()
  .describe(`${KROGER_BANNER_TEXT} Optional with store_id: QFC ids start with 705, Fred Meyer ids with 701; 024 ids are Jay C Food Stores or Kroger stores, told apart by the store's own record; anything else is kroger.`);

/**
 * Broad tools served as OpenAI last approved them. Its daily scan held the later
 * versions for review (Costco include_purchasable, the Jay C banner on Kroger
 * categories; seen 2026-12-18) and kept these live, so serving anything else only
 * leaves a finding open. /mcp has the current versions. The other Kroger tools stay
 * as published, without the Smith's banner (2026-12-30).
 */
const APPROVED_BROAD: Record<string, Definition> = {
  get_costco_product: {
    description:
      "Get full Costco product detail for up to 20 items: description, features, specs, variants, member-only flag, purchase limits, delivery fee, promotions with dates. Online price only; use get_costco_prices for warehouse prices. With include_online_stock, each item adds online_stock: live ship-to-home status (in_stock, low_stock, out_of_stock, back_order, presell, ship_restricted, or no_record) and estimated_delivery_date for a ZIP - the only way to read online stock, and it works for items search does not return. online_stock is distribution-center stock: a limited drop can read in_stock while its page is closed. With include_storefront_status, each item adds storefront_status: status open (page loads), waiting_room (Costco's Queue-it queue), event_ended, page_unavailable (Costco error page) or unknown - alert on restocks only when online_stock is in_stock and storefront_status is open. buyable is a catalog flag, not stock.",
    hide: ["include_purchasable"],
    params: {
      item_id: COSTCO_ITEM_ID.optional(),
      item_ids: z.array(COSTCO_ITEM_ID).min(1).max(20).optional().describe("Up to 20 ids in one call (us/ca only). Pass item_id or item_ids."),
    },
  },
  search_kroger: {
    description:
      "Search Kroger, QFC, Fred Meyer or Jay C Food Stores products by keyword (banner). Returns banner, store, total (all matches, the site counts up to 1000), count and products with upc (for get_kroger_product and get_kroger_prices), name, brand, url, image, price, list_price, promo_price with promo_ends_at, price_display, unit_price_display, nfor / nfor_price (multi-buy), size, in_stock (null when the store has no stock record), stock_level, SNAP eligibility, dietary info, category and rating (average, count, star distribution; no review text). Only the first page (up to 24 products) is available and there is no sort: page above 1 is a 400, not charged. Prices, promotions, stock and aisle are those of the store returned in store (location_id, name, banner, division, store_number, address): a store the site chooses, which can change between calls and cannot be picked here. For one specific store use get_kroger_prices with a store_id from find_kroger_stores. Prices are integer cents (price 399 = $3.99). Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerBanner(),
    },
  },
  get_kroger_product: {
    description:
      "One Kroger, QFC, Fred Meyer or Jay C Food Stores product by product_url or upc: the search fields plus description, nutrition facts, ingredients, allergens, images, country of origin, dimensions, weight, dietary flags, the aisle at the store (store_location) and breadcrumbs. Prices, promotions, stock and aisle are those of the store returned in store (location_id, name, banner, division, store_number, address): a store the site chooses, which can change between calls and cannot be picked here. For one specific store use get_kroger_prices with a store_id from find_kroger_stores. Prices are integer cents (price 399 = $3.99). An unknown upc is a charged 404. Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      product_url: z.string().min(1).max(500).optional()
        .describe("Full or relative product URL on kroger.com, qfc.com, fredmeyer.com or jaycfoods.com (products[].url of search_kroger), e.g. An absolute URL sets the banner; a banner that contradicts its host is a 400."),
      banner: krogerBanner(),
    },
  },
  get_kroger_prices: {
    description:
      "Price, promotion, stock and aisle for 1 to 25 UPCs at one Kroger, QFC, Fred Meyer or Jay C Food Stores store you choose (store_id from find_kroger_stores). The same item is priced differently by banner and by store (Folgers Classic Roast ground coffee: $15.69 at Jay C Food Stores Seymour, IN, $16.99 at Kroger Cincinnati on 2026-11-28). Per UPC: upc, name, brand, size, url, image, price, promo_price, promo_ends_at, on_sale, price_display, unit_price_display, in_stock (null when the store has no stock record), stock_level, quantity (the number the site reports as available; an estimate, not a shelf count), aisle (description, number, side, bay, shelf), fulfillment (pickup, delivery, in_store, ship) and priced_at (the store that priced it). UPCs the site does not know are listed in not_found. Also store (location_id, name, banner, address) and count. Prices are integer cents (price 399 = $3.99). An unknown store_id is a charged 404. Can take up to about a minute. Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerStoreBanner(),
    },
  },
  find_kroger_stores: {
    description:
      "Kroger, QFC, Fred Meyer or Jay C Food Stores stores near a ZIP or a city / address (nearest first), or one store by store_id. Send exactly one of zip, query or store_id. Each store: location_id (use it as store_id on get_kroger_prices, get_kroger_coupons and get_kroger_suggestions), banner, type (store or fuel_center), name, store_number, address (line1, city, state, zip), coordinates (lat, lng), phone, timezone, hours, open_24_hours, departments (name, phone, hours), has_pharmacy, has_fuel_center, pickup, delivery and distance_miles. Fuel center locations only, no fuel prices. Partner fuel stations are never returned; other Kroger banners only with include_other_banners. An unknown store_id is a charged 404. Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerStoreBanner(),
    },
  },
  get_kroger_deals: {
    description:
      "This week's weekly digital deals of Kroger, QFC, Fred Meyer or Jay C Food Stores: deals_week (id, ends_at: the promotion end most deal items share) and banner, store, total (all matches, the site counts up to 1000), count and products with upc (for get_kroger_product and get_kroger_prices), name, brand, url, image, price, list_price, promo_price with promo_ends_at, price_display, unit_price_display, nfor / nfor_price (multi-buy), size, in_stock (null when the store has no stock record), stock_level, SNAP eligibility, dietary info, category and rating (average, count, star distribution; no review text). Only the first page (up to 24 products) is available and there is no sort: page above 1 is a 400, not charged. Items on a store promotion carry promo_price and promo_ends_at; items whose deal is a digital coupon show the shelf price (the coupon and its deal price are in get_kroger_coupons, tag Weekly Digital Deals). Prices, promotions, stock and aisle are those of the store returned in store (location_id, name, banner, division, store_number, address): a store the site chooses, which can change between calls and cannot be picked here. For one specific store use get_kroger_prices with a store_id from find_kroger_stores. Prices are integer cents (price 399 = $3.99). The printed weekly ad circular is not available. Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerBanner(),
    },
  },
  get_kroger_coupons: {
    description:
      "The digital coupons offered at one Kroger, QFC, Fred Meyer or Jay C Food Stores store (store_id, or the banner's store nearest a zip; send one, not both), 24 per page, optionally one department (category) or a text match (query). Each coupon: id, brand, title, description, details (the terms), savings (type amount_off / percent_off / price / free_item / other, amount in cents, percent), type, min_quantity, categories, tags (Weekly Digital Deals, Delivery Only...), valid_for (pickup, delivery, in_store), max_redemptions, starts_at, clip_by, expires_at (YYYY-MM-DD) and image. Also store, page, page_size, count, total_at_store (before any filter), has_more and the categories to filter on. Listing only: coupons are not clipped and no account is used. Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerStoreBanner(),
    },
  },
  get_kroger_suggestions: {
    description:
      "Kroger, QFC, Fred Meyer or Jay C Food Stores search box suggestions for a partial query: suggestions (text, type), count and the store they were asked for. Without store_id the banner's store nearest a representative ZIP is used (Kroger 45202 Cincinnati, QFC 98101 Seattle, Fred Meyer 97201 Portland, Jay C Food Stores 47274 Seymour, IN). Failed calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: krogerStoreBanner(),
    },
  },
  get_kroger_category: {
    description:
      "A Kroger, QFC or Fred Meyer category listing by /pl/ URL or taxonomy_id (send one, not both): category (id, name, url) and banner, store, total (all matches, the site counts up to 1000), count and products with upc (for get_kroger_product and get_kroger_prices), name, brand, url, image, price, list_price, promo_price with promo_ends_at, price_display, unit_price_display, nfor / nfor_price (multi-buy), size, in_stock (null when the store has no stock record), stock_level, SNAP eligibility, dietary info, category and rating (average, count, star distribution; no review text). Only the first page (up to 24 products) is available and there is no sort: page above 1 is a 400, not charged. Prices, promotions, stock and aisle are those of the store returned in store (location_id, name, banner, division, store_number, address): a store the site chooses, which can change between calls and cannot be picked here. For one specific store use get_kroger_prices with a store_id from find_kroger_stores. Prices are integer cents (price 399 = $3.99). Failed upstream calls are not charged (they are retried automatically); a not-found is charged.",
    params: {
      banner: z.enum(["kroger", "qfc", "fred_meyer"]).optional()
        .describe("The store banner: kroger (kroger.com, default), qfc (QFC, qfc.com: Washington and Oregon) or fred_meyer (Fred Meyer, fredmeyer.com: the Pacific Northwest and Alaska, grocery plus general merchandise, apparel and home). Defaults to kroger. Prices differ by banner and by store."),
      url: z.string().min(1).max(400).optional()
        .describe("A category listing URL (/pl/<name>/<id>) on kroger.com, qfc.com or fredmeyer.com, e.g. 'https://www.fredmeyer.com/pl/headphones-earbuds-headsets/2900300001'. The URL's host sets the banner."),
    },
  },
};

/**
 * Tools added to /chatgpt alone after the 1.2 review (owner, 2026-12-18), picked by
 * customer demand and success rate. The other directories keep the reviewed broad
 * set. Each has its own text, so it names only tools and inputs ChatGPT has.
 */
export const CHATGPT_ADDED_PLATFORMS = ["mercadolibre", "vinted", "allegro"] as const;

export const CHATGPT_ADDED: Record<string, Definition> = {
  get_home_depot_stores: {
    description:
      "Find Home Depot stores near a place. US: near a ZIP, city or address, with store number, address, coordinates, distance, phones, hours and services. Canada (country 'ca'): near a postal code or city, or latitude + longitude, with 7 dated days of hours. Use the store number as store_id in get_home_depot_availability.",
  },
  get_home_depot_availability: {
    description:
      "Check one Home Depot item at a store. US: price, promotions and pickup stock at store_id, and/or delivery options, dates and charges to a zip (pass either or both). Canada (country 'ca'): store_id is required; returns the store's price, units in the store, aisle, bay and online units; zip is not accepted.",
    // Several items and stores in one call came after the review.
    hide: ["item_ids", "store_ids"],
    params: {
      item_id: z.string().min(1).describe("Item id, e.g. '206566893', or homedepot.com URL; for ca a 10-digit id, e.g. '1001769719', or homedepot.ca link."),
    },
  },
  // Both searches: the full filter sets were held by OpenAI's scan (2026-12-18), so only the common filters are offered.
  search_mercadolibre: {
    description:
      "Search Mercado Libre listings in Mexico, Brazil (Mercado Livre), Argentina or Colombia by keywords, condition and price range, sorted by relevance or price. About 48 listings per page with title, URL, price and currency, discount, seller, rating, item_id and product_id. Use a product_id or item_id with get_mercadolibre_product, and a category_id with get_mercadolibre_best_sellers.",
    hide: ["seller_id", "seller_nickname", "min_discount", "full_fulfillment", "official_stores_only", "interest_free_installments"],
    params: {
      query: z.string().min(1).max(200).describe("Search keywords, e.g. 'samsung galaxy s26'."),
    },
  },
  get_mercadolibre_product: {
    description:
      "Get one Mercado Libre product or listing by URL, product_id or item_id: title, price, list price, installments, promotions, the featured seller with reputation, stock, shipping, rating with its star distribution, variations, specs, description, pictures and category_id. Only the featured seller is returned, units sold is a lower bound, and some fields are null where the page omits them. Can take about 10 seconds.",
  },
  get_mercadolibre_best_sellers: {
    description:
      "Get the ranked top 20 best sellers in a Mercado Libre category in Mexico, Argentina or Colombia: rank, price, discount, installments, rating, units sold as a lower bound and seller where shown. Not available for Brazil. Take category_id from search_mercadolibre or get_mercadolibre_product; its prefix must match the country (MLM mx, MLA ar, MCO co).",
  },
  search_vinted: {
    description:
      "Search second-hand listings on one of 27 Vinted country sites (fr by default; uk, us, de, pl, es, it, nl, au and more) by keywords, condition and price range, sorted by relevance, newest or price. Put the brand, size or color in the query. 96 items per page, pages 1-10. Each item has id, title, URL, price and currency, service_fee (the Vinted fee the buyer pays on top), total_price, brand, size, condition, favourite count and photos. Sold items are not searchable. Use an item id with get_vinted_product.",
    hide: ["category_id", "brand_ids", "size_ids", "color_ids", "material_ids"],
    params: {
      query: z.string().min(1).max(200).describe("Search keywords, e.g. 'barbour jacket size M'."),
    },
  },
  get_vinted_product: {
    description:
      "Get one Vinted listing by item id or URL: title, description, price and currency, brand, size, condition, color, material, upload time as Vinted words it, category, photos, favourite count, whether it is reserved, sold or can be bought now, and the seller's rating and feedback count. Sold listings still return their last price. With a URL, that URL's own country site is used.",
  },
  search_allegro: {
    description:
      "Search offers on Allegro, a marketplace in Poland, Czechia, Slovakia and Hungary, by keywords, condition and price range, sorted by relevance, price, popularity or newest. 60 offers per page with title, URL, price and currency, price with delivery, condition, seller rating, offer_id and product_id. Use an offer_id with get_allegro_offer, and a product_id with get_allegro_product_offers. Titles are in the site's language.",
    hide: ["category_id", "smart", "buying_format", "deals"],
  },
  get_allegro_offer: {
    description:
      "Get one Allegro offer (one seller's listing) by offer number or link: title, condition, price, original price, price with delivery, stock, units sold recently, auction state or fixed price, parameters such as EAN and brand, description, images, delivery methods with price and estimated date, returns, warranty, product rating, product_id for get_allegro_product_offers, and the seller's rating. lowest_price_30d is the lowest price in the 30 days before a discount, shown only on discounted offers. Sites: pl (allegro.pl, PLN, default), cz (allegro.cz, CZK), sk (allegro.sk, EUR) and hu (allegro.hu, HUF); sk and hu can take up to a minute. Titles and labels are in the site's language.",
  },
  get_allegro_product_offers: {
    description:
      "Compare every seller's offer for one Allegro product. 60 offers per page, sortable by price or price with delivery and filterable by condition, price and Allegro Smart!. Each offer has price, price with delivery, delivery estimate, condition, seller rating, stock where shown and is_featured (the offer Allegro shows first). Sites: pl (allegro.pl, PLN, default), cz (allegro.cz, CZK), sk (allegro.sk, EUR) and hu (allegro.hu, HUF); sk and hu can take up to a minute. Titles and labels are in the site's language.",
    params: {
      smart: z.boolean().optional().describe("Only offers with Allegro Smart! (free delivery and returns for members)."),
    },
  },
};

/** Tools whose shared text OpenAI's scan held (2026-12-21) for claiming more than the tool does. */
export const CHATGPT_OWN_TEXT: Record<string, Definition> = {
  screenshot_url: {
    description: "Take a full-page screenshot of one public web page. Returns a PNG image as a base64 data URI, with its size in bytes.",
    params: {
      url: z.string().min(1).max(2048).describe("The public web page to capture, e.g. 'https://example.com'."),
    },
  },
};

/** Exposed core tools. Anything else the core registrars add is removed. */
export const CHATGPT_TOOLS = [
  "search_google",
  "google_news",
  "google_shopping",
  "google_maps_search",
  "google_maps_place",
  "google_maps_reviews",
  "company_enrich",
  "extract_url",
  "map_website",
  "crawl_website",
  "get_crawl_status",
  "cancel_crawl",
  "batch_extract",
  "get_batch_status",
  "cancel_batch",
  "get_usage",
] as const;

/**
 * Taken out of /chatgpt and /claude (owner, 2026-12-18 and 2026-12-24); the other
 * directories keep them. OpenAI's scan never published the four TikTok tools and gave no reason.
 */
export const CHATGPT_REMOVED: ReadonlySet<string> = new Set([
  "company_enrich",
  "get_tiktok_ad",
  "search_tiktok_ads",
  "get_tiktok_top_ads",
  "get_tiktok_video_transcript",
]);

/** Core texts that name a removed tool, as served at /chatgpt. */
const CHATGPT_TEXT: Partial<Record<CoreTool, string>> = {
  google_maps_search:
    "Search Google Maps for businesses and places, with rating, review count, address, phone, website, hours and a place_id. Put the area in the query, for example 'coffee shops in Austin TX'. Pass a place_id to google_maps_place for full details, or google_maps_reviews for reviews.",
};

export const DESCRIPTIONS: Record<(typeof CHATGPT_TOOLS)[number], string> = {
  search_google:
    "Search Google and return the results page as structured data: organic results with title, link and snippet, the AI Overview, related questions, videos and local results. Use it when the user needs current information from the web.",
  google_news:
    "Search Google News by keyword, or browse a topic, story or publication by its token. Returns articles with title, source, link and date, the first 20 by default (change with limit).",
  google_shopping:
    "Search Google Shopping for products, with prices, ratings and the stores selling them. Returns the top 10 results by default (change with limit).",
  google_maps_search:
    "Search Google Maps for businesses and places, with rating, review count, address, phone, website, hours and a place_id. Put the area in the query, for example 'coffee shops in Austin TX'. Pass a place_id to google_maps_place for full details, google_maps_reviews for reviews, or company_enrich for the business's published contact details.",
  google_maps_place:
    "Get full details for one Google Maps place by place_id or data_cid: address, phone, website, opening hours, rating, review count and category.",
  google_maps_reviews:
    "Get reviews for one Google Maps place by place_id or data_id, with rating, review text and date. Page through more reviews with next_page_token.",
  company_enrich:
    "Find a company's published contact details from its website or a Google Maps place_id: emails, phone numbers, social profiles and the contact page, plus the owner or founder's name and title when a page on the site names them, with the page that names them. Provide url or place_id. Takes 10 to 45 seconds.",
  extract_url:
    "Read one public web page and return its content as Markdown, plain text or HTML. Use it when the user gives a URL or asks what a specific page says. Use mode 'advanced' only when the normal read comes back empty because the page builds its content with JavaScript. Private and local network addresses are rejected.",
  map_website:
    "List the page URLs of a website from its sitemaps and start page, deduplicated and optionally filtered by keyword or path, with last-modified dates when the site publishes them. Respects robots.txt. Use it to choose pages to read with extract_url or batch_extract.",
  crawl_website:
    "Start a crawl job that follows links from one URL and returns the content of the same site's pages as Markdown, text or HTML. Respects robots.txt. Waits up to wait_seconds; if the crawl is still running, returns a job id to check with get_crawl_status. Results are kept for 3 days.",
  get_crawl_status:
    "Get a crawl job's status, page counts and page results, paged by cursor. Can wait for the job to finish.",
  cancel_crawl:
    "Stop a running crawl job. This cannot be undone; pages already read stay available. Returns an error if the job has already finished.",
  batch_extract:
    "Start a job that reads a list of URLs and returns each page as Markdown, text or HTML, in input order. Invalid URLs are reported and skipped. Respects robots.txt. Waits up to wait_seconds; if the job is still running, returns a job id to check with get_batch_status. Results are kept for 3 days.",
  get_batch_status:
    "Get a batch job's status, page counts and results in input order, paged by cursor. Can wait for the job to finish.",
  cancel_batch:
    "Stop a running batch job. This cannot be undone; pages already read stay available. Returns an error if the job has already finished.",
  get_usage:
    "Show the connected Scavio account's plan, remaining credit balance and credits used in the current period.",
};

/** Inputs not exposed in this profile. The zod object strips them if sent anyway. */
export const HIDDEN_PARAMS: Partial<Record<(typeof CHATGPT_TOOLS)[number], string[]>> = {
  // resolve_goto is not in the reviewed 1.2.2 set: a new param means a new review.
  search_google: ["include_html", "location", "uule", "web_only", "resolve_goto"],
  google_shopping: ["location", "uule"],
  google_maps_search: ["ll"],
  crawl_website: ["webhook_url"],
  batch_extract: ["webhook_url"],
};

const MODE = z
  .enum(["normal", "advanced"])
  .optional()
  .describe("'normal' (default), or 'advanced' to render JavaScript for pages that build their content in the browser.");

/** Inputs whose shared definition quotes credits or plan names, replaced here. */
export const PARAM_OVERRIDES: Partial<Record<(typeof CHATGPT_TOOLS)[number], Record<string, z.ZodType>>> = {
  extract_url: { mode: MODE },
  map_website: {
    mode: MODE,
    limit: z.number().int().min(1).max(5000).optional().describe("Maximum number of URLs to return (default 200)."),
  },
  crawl_website: { mode: MODE },
  batch_extract: { mode: MODE },
  company_enrich: {
    place_id: z
      .string()
      .min(10)
      .max(300)
      .optional()
      .describe("A Google Maps place_id from google_maps_search. The listing is looked up first, then its website is read. Provide this or url."),
  },
  google_shopping: {
    limit: z.number().int().min(1).max(100).optional().describe("Maximum shopping_results returned (default 10)."),
  },
  google_news: {
    limit: z.number().int().min(1).max(100).optional().describe("Maximum news_results returned (default 20)."),
  },
};

/** Billing counters, timings, request ids and job timestamps: not needed to answer the user. */
const STRIPPED_KEYS = new Set([
  "credits",
  "credits_used",
  "credits_remaining",
  "response_time",
  "time_taken_displayed",
  "cached",
  "fetched_at",
  "request_id",
  "status_url",
  "created_at",
  "started_at",
  "completed_at",
]);

/** 402 text of every listing without its own (HostProfile.outOfCredits). */
export const OUT_OF_CREDITS = "This Scavio account has no credits left, so the request was not run.";
/**
 * /chatgpt only. OpenAI's plugin guidelines (5.1) allow explaining a missing entitlement and
 * linking to an informational page about plans; a checkout, pricing or billing link is not
 * allowed, and neither is promoting an upgrade.
 */
export const CHATGPT_OUT_OF_CREDITS =
  "This Scavio account does not have enough credits, so the request was not run. " +
  "Retrying it or calling other Scavio tools will give the same result, so stop here and tell the user. " +
  "Their Scavio connection stays active and works again once the account has credits. " +
  "How credits and plans work: https://scavio.dev/docs/credits";
/** The reconnect message a host profile shows when its stored key stops working. */
export const notAuthorizedFor = (app: string) =>
  `The Scavio connection is no longer authorized. Reconnect Scavio in ${app} and try again.`;
export const CHATGPT_NOT_AUTHORIZED = notAuthorizedFor("ChatGPT");

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type ToolResult = { content?: { type: string; text?: string }[]; isError?: boolean; [k: string]: unknown };

/** Pricing, billing and plan words; kept in step with BANNED in scripts/chatgpt-check.mjs. */
const PRICING =
  /\b\d+\s*cr\b|\bcredits?\b|\bfree\b(?! shipping)|\bPAYG\b|\bBootstrap\b|\bStartup\b|\bGrowth\b|\bProject\b|\bHobby\b|\bbill(ed|ing)?\b|\bupgrade\b|\btop up\b|\bultra\b|\bcost\b/i;

const balanced = (s: string) => (s.match(/\(/g)?.length ?? 0) === (s.match(/\)/g)?.length ?? 0);

/**
 * Remove pricing from a shared description. Sentences end at a period followed
 * by whitespace (so domains and field paths like data.location survive). In a
 * sentence that quotes pricing, drop just the clauses that do; drop the whole
 * sentence when its opening clause does or what is left would not parse.
 */
export function scrubPricing(text: string): string {
  const sentences = text.split(/(?<=\.)\s+/);
  const kept = sentences.map((sentence) => {
    if (!PRICING.test(sentence)) return sentence;
    const parts = sentence.split(/(, |; | - )/);
    if (PRICING.test(parts[0])) return "";
    let out = parts[0];
    for (let i = 1; i < parts.length; i += 2) if (!PRICING.test(parts[i + 1])) out += parts[i] + parts[i + 1];
    if (!balanced(out) || PRICING.test(out)) return "";
    return /[.!?]$/.test(out) ? out : `${out}.`;
  });
  return kept.filter(Boolean).join(" ").trim();
}

export function stripTelemetry(value: Json): Json {
  if (Array.isArray(value)) return value.map(stripTelemetry);
  if (value && typeof value === "object") {
    const out: { [k: string]: Json } = {};
    for (const [k, v] of Object.entries(value)) if (!STRIPPED_KEYS.has(k)) out[k] = stripTelemetry(v);
    return out;
  }
  return value;
}

/** v2 social answers: created_at and started_at inside `data` belong to the video, not to the request. */
function stripEnvelope(value: Json): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !STRIPPED_KEYS.has(k)));
}

/** get_usage returns the account's plan settings too; keep only what answers "how much do I have left". */
function projectUsage(value: Json): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out: { [k: string]: Json } = {};
  if ("plan" in value) out.plan = value.plan;
  if ("credit_balance" in value) out.credit_balance = value.credit_balance;
  if ("searches_used" in value) out.credits_used_this_period = value.searches_used;
  if ("period_start" in value) out.period_start = value.period_start;
  return out;
}

function reshapeResult(name: string, result: ToolResult, strip: (v: Json) => Json): ToolResult {
  const content = result.content?.map((part) => {
    if (part.type !== "text" || typeof part.text !== "string") return part;
    if (result.isError) {
      return part.text.startsWith(OUT_OF_CREDITS_PREFIX) ? { ...part, text: currentRequest()?.outOfCredits ?? OUT_OF_CREDITS } : part;
    }
    let parsed: Json;
    try {
      parsed = JSON.parse(part.text) as Json;
    } catch {
      return part;
    }
    const shaped = name === "get_usage" ? projectUsage(parsed) : strip(parsed);
    return { ...part, text: JSON.stringify(shaped) };
  });
  return { ...result, content };
}

function wrap(name: string, tool: RegisteredTool, notAuthorized: string, strip: (v: Json) => Json = stripTelemetry) {
  const original = tool.handler as (...args: unknown[]) => Promise<ToolResult>;
  return async (...args: unknown[]): Promise<ToolResult> => {
    try {
      return reshapeResult(name, await original(...args), strip);
    } catch (err) {
      if (err instanceof McpError && err.message.includes(INVALID_KEY_MESSAGE)) {
        // A set is shared by several apps, so the app to name comes from the request.
        throw new McpError(ErrorCode.InternalError, currentRequest()?.notAuthorized ?? notAuthorized);
      }
      throw err;
    }
  };
}

/** Keep a shared tool with its own description and inputs, pricing clauses removed. */
export function applyShared(name: string, tool: RegisteredTool, notAuthorized: string, socialV2 = false): void {
  const shape = { ...((tool.inputSchema as z.ZodObject | undefined)?.shape ?? {}) } as Record<string, z.ZodType>;
  for (const [param, schema] of Object.entries(shape)) {
    if (schema.description) shape[param] = schema.describe(scrubPricing(schema.description));
  }
  // A page reader outside the core set (screenshot_url) must not bring 'ultra' back.
  const modes = (z.toJSONSchema(z.object(shape), { unrepresentable: "any", io: "input" }).properties?.mode as { enum?: unknown[] } | undefined)?.enum;
  if (modes?.includes("ultra")) shape.mode = MODE;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tool.update({ description: scrubPricing(tool.description ?? ""), paramsSchema: shape as any, callback: wrap(name, tool, notAuthorized, socialV2 && MOVED.test(name) ? stripEnvelope : stripTelemetry) as any });
}

/** Replace a tool's text and inputs with the listing's own, when it has one. */
function applyDefinition(tool: RegisteredTool, own?: Definition): void {
  if (!own) return;
  const shape = { ...(tool.inputSchema as unknown as z.ZodObject).shape, ...own.params } as Record<string, z.ZodType>;
  for (const hidden of own.hide ?? []) delete shape[hidden];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tool.update({ description: own.description, paramsSchema: shape as any });
}

/**
 * Turn the tools registered by CHATGPT_PLATFORMS + get_usage (core) and
 * CHATGPT_BROAD_PLATFORMS (broad) into the ChatGPT profile: remove the rest,
 * rewrite descriptions and inputs, wrap handlers.
 */
export function applyChatgptProfile(
  registered: Map<string, RegisteredTool>,
  broad: Map<string, RegisteredTool> = new Map(),
  app = "ChatGPT",
  plugin = false,
  socialV2 = false,
): void {
  const notAuthorized = notAuthorizedFor(app);
  if (!plugin) return applyFixedProfile(registered, broad, { name: app, keep: CHATGPT_TOOLS, notAuthorized });
  applyFixedProfile(registered, broad, {
    name: app,
    keep: CHATGPT_TOOLS.filter((n) => !CHATGPT_REMOVED.has(n)),
    drop: CHATGPT_REMOVED,
    text: CHATGPT_TEXT,
    own: CHATGPT_OWN_TEXT,
    added: CHATGPT_ADDED,
    socialV2,
    notAuthorized,
  });
}

export type CoreTool = (typeof CHATGPT_TOOLS)[number];

/**
 * Shared by every fixed-tool-set profile (/chatgpt, /claude): keep the `keep`
 * core tools with the reviewed DESCRIPTIONS and inputs, apply the shared rules
 * to the broad tools, remove every other core tool.
 */
export function applyFixedProfile(
  registered: Map<string, RegisteredTool>,
  broad: Map<string, RegisteredTool>,
  opts: { name: string; keep: readonly CoreTool[]; notAuthorized: string; dropUnlisted?: boolean; drop?: ReadonlySet<string>;
    text?: Partial<Record<CoreTool, string>>; added?: Record<string, Definition>; own?: Record<string, Definition>; socialV2?: boolean },
): void {
  for (const [name, tool] of broad) {
    const added = opts.added?.[name];
    if (!added && (BROAD_EXCLUDED.has(name) || registered.has(name) || opts.drop?.has(name))) tool.remove();
    else {
      applyShared(name, tool, opts.notAuthorized, opts.socialV2);
      applyDefinition(tool, added ?? opts.own?.[name] ?? APPROVED_BROAD[name]);
    }
  }
  const keep = new Set<string>(opts.keep);
  for (const [name, tool] of registered) {
    if (!keep.has(name)) {
      if (opts.dropUnlisted || CORE_EXCLUDED.has(name) || opts.drop?.has(name)) tool.remove();
      else {
        applyShared(name, tool, opts.notAuthorized);
        applyDefinition(tool, opts.own?.[name]);
      }
      continue;
    }
    const key = name as CoreTool;
    const shape = { ...((tool.inputSchema as z.ZodObject | undefined)?.shape ?? {}) } as Record<string, z.ZodType>;
    for (const hidden of HIDDEN_PARAMS[key] ?? []) delete shape[hidden];
    Object.assign(shape, PARAM_OVERRIDES[key] ?? {});

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool.update({ description: opts.text?.[key] ?? DESCRIPTIONS[key], paramsSchema: shape as any, callback: wrap(name, tool, opts.notAuthorized) as any });
  }
  const missing = [...opts.keep.filter((n) => !registered.has(n)), ...Object.keys(opts.added ?? {}).filter((n) => !broad.has(n))];
  if (missing.length) throw new Error(`[scavio-mcp] ${opts.name} profile: tools not registered: ${missing.join(", ")}`);
}
