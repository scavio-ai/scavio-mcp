import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/marktplaats.ts (Marktplaats, the Netherlands' largest classifieds marketplace, and its
// Belgian sites 2dehands.be and 2ememain.be; EUR). 1 credit on every tool; seller_listings page 2 and later 2. Rules the
// backend enforces and zod here does not: search takes query or category_id (or both); price_min not above price_max;
// postcode and distance_km go together; listing takes id or url; seller and seller_listings take seller_id or url;
// price_guide is marktplaats.nl only. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "Marktplaats (marktplaats.nl, the Netherlands' largest classifieds marketplace) or its Belgian sites 2dehands.be (Dutch) and 2ememain.be (French), chosen with site; prices in EUR";
const BILL = "credits_used is what was charged. Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit (${BILL}) Allow a client timeout of at least 120 s.`;
const MARKET = "site, country, language, currency (EUR)";
const PRICE =
  "price (euros as a number; null when the ad shows no amount), price_type (fixed, min_bid, fast_bid, see_description, free), currency";
const CARD = `position, id (the input of get_marktplaats_listing), title, description_snippet, ${PRICE}, condition, delivery, attributes [{key, value}], city, country, distance_km (with a postcode), posted_label (as the site writes it: Vandaag, 27 nov 26...), image, image_count, category_id, l1_category_id, reserved, paid_placement, placement (top_ad, day_topper, top_block), seller {id, type (business for business ads, else null), business_name (business sellers only), verified}, url`;
const FACETS =
  "facets [{id, key, label, values [{id, key, label, count, selected}]}] (value ids are the input of attribute_ids / filter_value_id), categories [{id, key, name, parent_id, count, selected}]";
const PII = "Private sellers' names, bidders, contact details, coordinates and licence plates are never returned.";

const site = () =>
  z.enum(["marktplaats.nl", "2dehands.be", "2ememain.be"]).optional()
    .describe("marktplaats.nl (default; Netherlands, Dutch), 2dehands.be (Belgium, Dutch) or 2ememain.be (Belgium, French). All EUR.");
const page = () => z.number().int().min(1).max(167).optional().describe("Page (1-167), 30 per page.");
const categoryId = () => z.union([z.string().min(1).max(7), z.number().int().positive()]);
const sellerRef = () => ({
  seller_id: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
    .describe("A seller id (items[].seller.id, e.g. '19190757'). Send this or url."),
  url: z.string().min(1).max(500).optional()
    .describe("Or a seller link from one of the three sites (/u/<name>/<id>/), instead of seller_id."),
});

export function registerMarktplaatsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/marktplaats/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_marktplaats",
    `Search live ads on ${SITE} by keywords and/or a top-level category, with condition, facet values, an asking-price range (EUR), a postcode + radius and a sort (relevance, newest, oldest, price_asc, price_desc). Returns ${MARKET}, query, suggested_query, category_id, sort, page, per_page, total, max_page (the site serves at most 167 pages), has_more, count, items [{${CARD}}], paid_placements (the paid block above the results, page 1), ${FACETS}, price_filter, filters_applied (what the site applied), notes. 30 per page. Sold listings and sold prices are not shown on the site. ${PII} ${ONE}`,
    {
      query: z.string().min(1).max(100).optional().describe("Keywords, e.g. 'iphone 13'. query or category_id is required."),
      site: site(),
      category_id: categoryId().optional()
        .describe("A top-level category id (get_marktplaats_categories categories[].id, e.g. '820' Telecommunicatie). For a subcategory use browse_marktplaats."),
      condition: z.enum(["new", "refurbished", "as_good_as_new", "used", "not_working"]).optional()
        .describe("new, refurbished, as_good_as_new, used or not_working (the site's condition filter)."),
      attribute_ids: z.array(z.union([z.string().min(1).max(9), z.number().int().positive()])).max(10).optional()
        .describe("Facet value ids from facets[].values[].id (e.g. 34 = shipping offered), at most 10."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(12)]).optional().describe("Lowest asking price in euros, e.g. 50."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(12)]).optional().describe("Highest asking price in euros, e.g. 200."),
      postcode: z.string().min(4).max(7).optional()
        .describe("A postcode in the site's country (NL '3511AB', BE '1000'), with distance_km: results near it, each with distance_km."),
      distance_km: z.number().int().min(1).max(250).optional().describe("Radius around postcode in km, e.g. 10 (with postcode)."),
      sort: z.enum(["relevance", "newest", "oldest", "price_asc", "price_desc"]).optional()
        .describe("relevance, newest, oldest, price_asc or price_desc. Without it: the site's own order."),
      page: page(),
    },
    post("search"),
  );

  server.tool(
    "browse_marktplaats",
    `A subcategory's listing page on ${SITE}: the subcategory, one facet value (filter_value_id), keywords and paging, as the category page serves them. Returns ${MARKET}, category, subcategory, filter_value_id, filter_applied, query, page, per_page, total, max_page, has_more, count, items [{${CARD}}], paid_placements, stats {total, average_asking_price, top_facets}, ${FACETS}, notes. The category page has no sort or distance option (search_marktplaats takes them, by top-level category). ${PII} ${ONE}`,
    {
      category: z.string().min(1).max(120)
        .describe("A top-level category key (get_marktplaats_categories categories[].key on the same site, e.g. 'fietsen-en-brommers'; keys are in the site's language)."),
      subcategory: z.string().min(1).max(120)
        .describe("A subcategory key of that category (get_marktplaats_categories with category_id lists them, e.g. 'fietsen-dames-damesfietsen')."),
      site: site(),
      filter_value_id: z.union([z.string().min(1).max(9), z.number().int().positive()]).optional()
        .describe("One facet value id of the subcategory (facets[].values[].id, e.g. '3408' = Batavus)."),
      query: z.string().min(1).max(100).optional().describe("Keywords within the subcategory, e.g. 'gazelle'."),
      page: page(),
    },
    post("browse"),
  );

  server.tool(
    "get_marktplaats_listing",
    `One ad on ${SITE} by id or link: ${MARKET}, id_requested, id_matches, id, title, description (phone numbers, emails and licence plates removed), description_truncated, ${PRICE}, condition, ad_type, bidding {enabled, minimum_next_bid, bid_count, bids [{amount, placed_at}]} (amounts and times only, never who bid), views, favorites, posted_at, reserved, buy_it_now, buyer_protection, category {id, name, full_name, parent_id, parent_name}, attributes [{label, value}], vehicle (cars: make, model, trim, year, mileage_km, fuel, transmission, body_type, power_hp, apk_expiry...; never the plate), shipping {delivery, options [{method, option, size_limit, carrier, price, price_text}], labels}, location {city, country}, seller {id, type (private or business), business_name (business only), member_for_years, member_for_text}, images, image_count, url, notes. A sold or removed ad is a charged 404. ${PII} ${ONE}`,
    {
      id: z.string().min(1).max(20).optional()
        .describe("A listing id (items[].id: m or a followed by digits, e.g. 'm2473524999'). Send this or url."),
      url: z.string().min(1).max(500).optional()
        .describe("Or an ad link from one of the three sites, instead of id (the link decides the site)."),
      site: site(),
    },
    post("listing"),
  );

  server.tool(
    "get_marktplaats_seller",
    `One seller on ${SITE} by id or link: ${MARKET}, seller_id_requested, id, type (private or business), business_name (business only), member_since, member_for_text, rating, review_count, city, city_source (profile, or listings: the one city all its live listings show), verified, url (business only), listings_total, notes. A private seller: id, member since, rating, review count and city only. A business seller's address, phone, email, chamber-of-commerce number and staff are never returned. Review texts are not returned. An unknown seller is a charged 404. ${ONE}`,
    {
      ...sellerRef(),
      site: site(),
    },
    post("seller"),
  );

  server.tool(
    "get_marktplaats_seller_listings",
    `A seller's live ads on ${SITE}, by seller id or link, 30 per page: ${MARKET}, seller {id, type, business_name}, page, per_page, total, max_page, has_more, count, items [{${CARD}}], notes. Page 1: 1 credit. Page 2 and later: 2 credits when the request's link does not carry the seller's current link name (the seller page is read twice), else 1. ${PII} ${BILL} Allow a client timeout of at least 120 s.`,
    {
      ...sellerRef(),
      site: site(),
      page: page(),
    },
    post("seller-listings"),
  );

  server.tool(
    "get_marktplaats_categories",
    `The category tree of ${SITE}: without category_id the top-level categories [{id, key, name}]; with a top-level category_id its subcategories [{id, key, name, parent_id, count}] with live listing counts. Returns ${MARKET}, category_id, parent, total, count, categories, notes. Ids are the same on all three sites; keys (the input of browse_marktplaats) and names are in each site's language. ${ONE}`,
    {
      site: site(),
      category_id: categoryId().optional()
        .describe("A top-level category id, e.g. '445': its subcategories with live listing counts. Without it: the top-level categories."),
    },
    post("categories"),
  );

  server.tool(
    "get_marktplaats_suggestions",
    `The search box's suggestions on ${SITE} for typed text: ${MARKET}, prefix, count, suggestions [{position, text, category_id, category_name, parent_id, parent_name}], notes. ${ONE}`,
    {
      prefix: z.string().min(1).max(100).describe("What a visitor has typed in the search box, e.g. 'fatb'."),
      site: site(),
    },
    post("suggestions"),
  );

  server.tool(
    "get_marktplaats_price_guide",
    `The asking-price range of current ads similar to a query on marktplaats.nl, as its search page shows it: ${MARKET}, query, total_results, count, bands [{band (low, mid, high), label, min_price, max_price, average_price, similar_ads_count}] (euros), notes. Asking prices of live ads, not sold prices or a market value. marktplaats.nl only (2dehands.be and 2ememain.be show no price guide: 400). ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What to price, e.g. 'playstation 5'."),
      site: z.literal("marktplaats.nl").optional().describe("marktplaats.nl only."),
    },
    post("price-guide"),
  );
}
