import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/grailed.ts: Grailed (grailed.com, the menswear and womenswear resale marketplace;
// one global storefront, USD). 1 credit per tool, except search_grailed by page depth (pages 1-5 1 credit, 6-10 2,
// 11-15 3, 16-20 4, 21-25 5) and get_grailed_seller_listings by seller_id (2). Rules the backend enforces and zod here
// does not: listing and similar need one of listing_id or url; seller and seller listings need one of seller_id,
// listing_id or url (refused inputs are a 400, not charged). No zod `.default()`: the MCP SDK would post a defaulted
// field on every call. Values are as shown by Grailed.

const SORTS = ["most_relevant", "latest_activity", "new", "heat", "price_asc", "price_desc"] as const;
const CONDITIONS = ["is_new", "is_gently_used", "is_used", "is_worn", "is_not_specified"] as const;
const DEPARTMENTS = ["menswear", "womenswear"] as const;
const STRATA = ["grailed", "hype", "sartorial", "basic"] as const;
const LOCATIONS = ["United States", "Canada", "United Kingdom", "Europe", "Asia", "Australia/NZ", "Other"] as const;
const BADGES = ["staff_pick", "by_grailed"] as const;

const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const SLOW = "Allow a client timeout of at least 180 s.";
const SITE = "Grailed (grailed.com, the menswear and womenswear resale marketplace; data as shown by Grailed).";
const PRICES = "Prices are US dollars as shown by Grailed (one global storefront). shipping is each listing's shipping price per buyer region (us, ca, uk, eu, asia, au, other), as shown by Grailed; enabled false means the seller does not ship there.";
const ITEM = "id (the listing_id input), title, url, price, price_drops (earlier prices, as shown), dropped, price_updated_at, designers, designer_names, category, category_path, size, category_size, department, condition, color, country_of_origin, styles, strata, badges, buy_now, make_offer, location (ships from), shipping, photo_count, cover_photo, follower_count, created_at, bumped_at, sold, seller {id, username, total_bought_and_sold, rating_average, rating_count, trusted_seller}";
const SELLER = "seller {id, username, location (region), location_code, country_code, joined_at, sold_count, rating_average, rating_count, rating_tags, total_bought_and_sold, listings_for_sale_count, follower_count, following_count, badges (trusted_seller, quick_responder, speedy_shipper, grailed_verified), is_trusted_partner, is_managed_seller, on_vacation}";
const PRIVACY = "Sellers come by id and username with their public stats; real names, avatars, addresses, payment details, buyer identities and the seller's own listing description are never returned.";

const strList = (description: string) =>
  z.union([z.string().min(1).max(600), z.array(z.string().min(1).max(80)).min(1).max(20)]).optional().describe(description);
const idField = (description: string) => z.union([z.number().int().positive(), z.string().regex(/^\d{1,12}$/)]).describe(description);
const listingRef = {
  listing_id: idField("Listing id (items[].id, the number in grailed.com/listings/<id>-...), e.g. 112123555. Send listing_id or url.").optional(),
  url: z.string().min(20).max(400).optional().describe("A grailed.com listing link (https://www.grailed.com/listings/<id>-<title>), instead of listing_id."),
};
const sellerId = (extra: string) => idField(`Seller id (seller.id of get_grailed_listing, items[].seller.id), e.g. 11211389.${extra}`);
const sellerRef = {
  seller_id: sellerId(" Send one of seller_id, listing_id or url.").optional(),
  ...listingRef,
};

export function registerGrailedTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/grailed/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_grailed",
    `Search the listings for sale on ${SITE} By keyword and / or filters, with sorts most_relevant (default), latest_activity (recently bumped or updated), new (newly listed), heat (trending), price_asc, price_desc. Returns query, sort, filters, page, page_size (40), total (Grailed's count of matches), total_pages, has_more, count, items [{${ITEM}}], facets (counts per designer, category path, size, department, condition, ships-from location, strata, color, badge), price_range {min, max}. Up to 25 pages of 40 (1,000 results per query, as on Grailed). Sold listings are not searchable (Grailed requires sign-in): sold prices come from get_grailed_listing and get_grailed_seller_sales. ${PRICES} ${PRIVACY} Credits by page depth: pages 1-5 1, 6-10 2, 11-15 3, 16-20 4, 21-25 5 (deeper pages take longer); credits_used says what was charged. ${BILL} ${SLOW}`,
    {
      query: z.string().min(1).max(200).optional().describe("Search keywords. Optional when a filter is sent. Example: rick owens geobasket."),
      sort: z.enum(SORTS).optional()
        .describe("most_relevant (default), latest_activity (recently bumped or updated), new (newly listed), heat (trending), price_asc or price_desc."),
      designers: strList("Designer names as get_grailed_designers (designers[].name) or facets.designers list them, e.g. Rick Owens; up to 20, listings by any of them."),
      category: strList("Category paths from get_grailed_categories: a top-level path (footwear, womens_tops ...) is expanded to all its subcategories; or subcategory paths (footwear.lowtop_sneakers)."),
      size: strList("Sizes as <top-level category>.<size value> (size_charts[].size_filter of get_grailed_categories), e.g. tops.m, footwear.10, bottoms.32."),
      condition: strList(`Conditions: ${CONDITIONS.join(", ")}.`),
      department: strList(`${DEPARTMENTS.join(" or ")}.`),
      strata: strList(`Grailed's market sections: ${STRATA.join(", ")} (grailed = Grails).`),
      location: strList(`Where the listing ships from: ${LOCATIONS.join(", ")}.`),
      badges: strList(`${BADGES.join(", ")} (by_grailed = listed by Grailed).`),
      price_min: z.number().min(0).max(1_000_000).optional().describe("Lowest listing price, USD."),
      price_max: z.number().min(0).max(1_000_000).optional().describe("Highest listing price, USD."),
      page: z.number().int().min(1).max(25).optional()
        .describe("Page, 1-based, 40 listings each, up to 25. Pages 1-5 cost 1 credit, 6-10 2, 11-15 3, 16-20 4, 21-25 5."),
    },
    post("search"),
  );

  server.tool(
    "get_grailed_listing",
    `One Grailed listing by id or link: id, title, url, status (active, sold, expired), price, price_drops, dropped, price_updated_at, created_at, sold, sold_at, sold_price, sold_shipping_price, sold_price_includes_shipping (on a sold listing: the sold price and the shipping the buyer paid, as shown by Grailed), designers, designer_names, collaboration, category, subcategory, category_path, department, size, pretty_size, exact_size, condition, color, country_of_origin, styles, strata, badges, buy_now, make_offer, was_digitally_authenticated (Grailed's own flag, as shown), shipping, measurements, photos, follower_count, ${SELLER}, seller_rating (on a sold listing: the rating, note, tags and date left for the sale; never who left it). ${PRICES} ${PRIVACY} A removed listing is a charged 404. ${ONE} The first call can take about 40 s. ${SLOW}`,
    listingRef,
    post("listing"),
  );

  server.tool(
    "get_grailed_similar",
    `The listings Grailed shows as similar to one listing (by id or link; sold listings too): listing_id, count (up to 30), items [{${ITEM}}]. ${PRICES} An unknown listing is a charged 404. ${ONE} ${SLOW}`,
    listingRef,
    post("similar"),
  );

  server.tool(
    "get_grailed_seller_sales",
    `A Grailed seller's rated sales, newest first, 25 per page, as shown on the seller's feedback: seller_id, page, page_size, count, has_more, sales [{id, rating (1-5), note, tags (left with the rating), rated_at, listing {id, title, url, designers, designer_names, size, pretty_size, category_path, strata, price (excludes shipping), price_drops, sold, sold_price_incl_shipping (the sold price as this feed shows it, shipping included), created_at, cover_photo}}]. Sales without a rating do not appear. Who left a rating is never returned. Prices are US dollars as shown by Grailed. An unknown seller is a charged 404. 1 credit per page. ${BILL} ${SLOW}`,
    {
      seller_id: sellerId(""),
      page: z.number().int().min(1).max(400).optional().describe("Page, 1-based, 25 rated sales each."),
    },
    post("seller-sales"),
  );

  server.tool(
    "get_grailed_seller",
    `A Grailed seller's public profile stats by seller_id, listing_id or listing link, as a listing page shows them: ${SELLER}, read_from_listing_id. By seller_id the stats are read from the seller's latest rated sale: a seller with no rated sales answers a charged 404 (send a listing_id of theirs instead). ${PRIVACY} ${ONE} By seller_id this takes about 20 s. ${SLOW}`,
    sellerRef,
    post("seller"),
  );

  server.tool(
    "get_grailed_seller_listings",
    `A Grailed seller's listings for sale by seller_id, listing_id or listing link: seller_id, ${SELLER}, total (the seller's listings for sale), count, excludes_listing_id, items [{${ITEM}}]. The first 30 in Grailed's own order only; there is no next page. When the listing passed is itself for sale Grailed leaves it out of the list and the total (excludes_listing_id). ${PRICES} ${PRIVACY} 1 credit by listing_id or url, 2 by seller_id. ${BILL} ${SLOW}`,
    sellerRef,
    post("seller-listings"),
  );

  server.tool(
    "get_grailed_designer",
    `A designer's page on Grailed by slug (optionally its menswear / womenswear or category page): designer {id, name, slug, departments}, department, category, title, bio, follower_count (main page), total (listings for sale), page_size, count, items [{${ITEM}}] (the first 40 in Grailed's default order), facets, price_range, related_pages. Designer pages ignore sort: use search_grailed with designers for other orders and deeper pages. ${PRICES} An unknown designer is a charged 404. ${ONE} ${SLOW}`,
    {
      slug: z.string().min(1).max(100).describe("Designer slug (designers[].slug of get_grailed_designers), e.g. rick-owens, maison-margiela, supreme."),
      department: z.enum(DEPARTMENTS).optional().describe("menswear or womenswear: the designer's department page."),
      category: z.string().min(1).max(100).optional()
        .describe("A category slug from get_grailed_categories (footwear, tops, low-top-sneakers, boots ...): the designer's page for that category."),
    },
    post("designer"),
  );

  server.tool(
    "get_grailed_category",
    `A category page on Grailed by slug: category {slug, title, department, category_paths}, total (listings for sale), page_size, count, items [{${ITEM}}] (the first 40 in Grailed's default order), facets, price_range. Use search_grailed with category for other orders and deeper pages. ${PRICES} An unknown category is a charged 404. ${ONE} ${SLOW}`,
    {
      slug: z.string().min(1).max(100).describe("Category slug from get_grailed_categories (top-level or subcategory slug), e.g. low-top-sneakers, tops, boots."),
      department: z.enum(DEPARTMENTS).optional().describe("menswear (default) or womenswear (for womens_* categories)."),
    },
    post("category"),
  );

  server.tool(
    "get_grailed_designers",
    `Every designer in Grailed's directory (about 7,300): total, query, count, designers [{id, name, slug, listing_count}]. query filters the list by name. name is the designers filter of search_grailed, slug the input of get_grailed_designer. ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(80).optional().describe("Designers whose name contains this text. Example: margiela."),
    },
    post("designers"),
  );

  server.tool(
    "get_grailed_categories",
    `Grailed's category tree and size charts: count, categories [{path, slug, name, department, subcategories [{path, slug, name, department}]}], size_charts {<top-level path>: [{value, text, short_text, size_filter}]}. path is the category filter of search_grailed, slug the input of get_grailed_category, size_filter the size filter of search_grailed. No input. ${ONE} ${SLOW}`,
    {},
    post("categories"),
  );
}
