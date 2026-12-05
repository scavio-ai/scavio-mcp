import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/discogs.ts: Discogs (discogs.com, the music database and record marketplace; one
// global site, visitor figures in USD). 1 credit per tool. Rules the backend enforces and zod here does not: search
// needs a query or at least one filter; marketplace search needs a query or at least one filter; decade must be a
// decade's first year; per_page must be 25, 50, 100 or 250 (refused inputs are a 400, not charged). No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Values are as shown by Discogs.

const SEARCH_TYPES = ["all", "release", "master", "artist", "label"] as const;
const SEARCH_SORTS = ["relevance", "title_asc", "title_desc", "year_asc", "year_desc", "have_desc", "want_desc"] as const;
const OFFER_SORTS = ["listed_newest", "listed_oldest", "condition_best", "condition_worst", "seller_asc", "seller_desc", "price_asc", "price_desc"] as const;
const SELLER_SORTS = [...OFFER_SORTS, "artist_asc", "artist_desc", "title_asc", "title_desc", "label_asc", "label_desc"] as const;
const MARKETPLACE_SORTS = ["price_asc", "price_desc", "listed_newest", "listed_oldest"] as const;
const CONDITIONS = ["mint", "near_mint", "very_good_plus", "very_good", "good_plus", "good", "fair", "poor"] as const;
const CURRENCIES = ["USD", "GBP", "EUR", "CAD", "AUD", "JPY", "CHF", "MXN", "BRL", "NZD", "SEK", "ZAR"] as const;
const RATINGS = ["positive", "neutral", "negative"] as const;
const SEARCH_MAX_PAGE = 400;
const MAX_PAGE = 2000;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SLOW = "This page is slow on Discogs' side (often 5-35 s); allow a client timeout of at least 180 s.";
const SITE = "Discogs (discogs.com, the music database and record marketplace; one global site, visitor prices in USD).";
const PRIVACY = "Sellers come by their public Discogs username and id with their rating and ratings count; never avatars, locations, seller terms, or buyer, reviewer or contributor usernames.";
const ROW_RELEASE = "release_id, title, url, artists [{name, artist_id, name_variation, join}], released, country, formats [{name, quantity, descriptions, text}], labels [{name, catalog_number, role, label_id}], master_id, image";
const OFFER = "listing_id, url, title, release_id, labels, catalog_number, media_condition, sleeve_condition, comments (the seller's comments), price and currency (the seller's own currency), price_text, shipping, shipping_text, about_total_usd (the 'about $X' figure Discogs shows: price plus shipping, converted to USD by Discogs), seller {username, seller_id, rating_percent, ratings_count}, ships_from, release_community {rating_average, have, want}";
const LISTING = "listing_id, url, media_condition, sleeve_condition, price, currency (the seller's currency), shipping {price, currency, price_usd, free_shipping_minimum}, listed_at, comments, offers_allowed, is_deal, available, photo_count, seller {username, seller_id, rating_percent, ratings_count}, ships_from";
const COMMUNITY = "community {have, want, rating_average, rating_count}";

const id = (kind: string, example: string) =>
  z.union([z.string().min(1).max(500), z.number().int().positive()]).optional()
    .describe(`A Discogs ${kind} id (e.g. ${example}), or its discogs.com link. Send the id or url.`);
const url = (path: string) =>
  z.string().min(1).max(500).optional().describe(`A discogs.com ${path} link, instead of the id.`);
const text = (max: number, description: string) => z.string().min(1).max(max).optional().describe(description);
const page = (max: number, description = `Page (1-${max}).`) => z.number().int().min(1).max(max).optional().describe(description);
const perPage = () =>
  z.union([z.literal(25), z.literal(50), z.literal(100), z.literal(250)]).optional()
    .describe("Rows per page: 25 (default), 50, 100 or 250.");
const condition = () =>
  z.enum(CONDITIONS).optional()
    .describe("A media grade: mint, near_mint, very_good_plus, very_good, good_plus, good, fair or poor.");
const username = () =>
  z.string().min(1).max(500)
    .describe("A Discogs seller username (seller.username of an offer), or the seller's discogs.com link. Example: recordsale-de.");

export function registerDiscogsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/discogs/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_discogs",
    `Search the database of ${SITE} By keywords (artist, title, label, catalogue number, barcode) and filters: type (all, release, master, artist, label), format, genre, style, country, year, decade; sorts: relevance, title_asc, title_desc, year_asc, year_desc, have_desc (most collected), want_desc (most wanted); 25 per page. Returns query, type, filters, sort, page, per_page, total, total_pages, has_more, count, results [{type, ... release: ${ROW_RELEASE}; master: master_id, title, url, artists, released, formats, labels, key_release_id; artist / label: artist_id or label_id, name, url, profile, image}], facets [{name (genre, style, format_name, format_description, country, decade, year, type), values [{value, count}]}], notes. Send a query or at least one filter. Search rows carry no prices. ${SLOW} ${ONE}`,
    {
      query: text(200, "Keywords, as typed in the Discogs search box (artist, title, label, catalogue number, barcode). Example: nirvana nevermind."),
      type: z.enum(SEARCH_TYPES).optional().describe("all (default), release, master, artist or label."),
      format: text(60, "A format as Discogs lists it in facets (e.g. Vinyl, CD, Cassette)."),
      genre: text(60, "A genre as Discogs lists it (e.g. Rock, Electronic, Jazz)."),
      style: text(60, "A style as Discogs lists it (e.g. House, Grunge)."),
      country: text(60, "A release country as Discogs lists it (e.g. UK, US, Germany)."),
      year: z.number().int().min(1860).max(2100).optional().describe("A release year."),
      decade: z.number().int().min(1890).max(2030).optional().describe("A decade's first year (e.g. 1990)."),
      sort: z.enum(SEARCH_SORTS).optional()
        .describe("relevance (default), title_asc, title_desc, year_asc, year_desc, have_desc (most collected) or want_desc (most wanted)."),
      page: page(SEARCH_MAX_PAGE, `Page (1-${SEARCH_MAX_PAGE}), 25 results each.`),
    },
    post("search"),
  );

  server.tool(
    "get_discogs_release",
    `One Discogs release (one pressing or edition) by id or link: release_id, title, url, artists, country, released, genres, styles, formats, labels [{name, catalog_number, role, label_id}] (the label plus the companies: pressed by, distributed by, ...), identifiers [{type (BARCODE, MATRIX_RUNOUT, LABEL_CODE, PRICE_CODE, ...), description, value}], tracklist [{position, title, duration_seconds, type, artists, credits, sub_tracks}], credits [{name, role, name_variation, artist_id, tracks}], release_notes, master_id, data_quality, blocked_from_sale, ${COMMUNITY}, marketplace {for_sale_count, lowest_price, currency USD}, statistics {last_sold, lowest_sold, median_sold, highest_sold, currency USD} (the release page's Statistics box, as shown by Discogs), image, image_count, videos, reviews_count, notes. The full sales history needs a Discogs login and is not returned. ${ONE}`,
    {
      release_id: id("release", "249504"),
      url: url("release"),
    },
    post("release"),
  );

  server.tool(
    "get_discogs_master",
    `One Discogs master release (the group of all versions of a recording) by id or link: master_id, title, url, artists, year, genres, styles, master_notes, key_release, tracklist, ${COMMUNITY}, marketplace {for_sale_count, lowest_price, currency USD} (as shown by Discogs), versions_total, versions_count, versions [{${ROW_RELEASE}}] (the first 40 versions only, oldest first), videos, reviews_count, notes. Versions past the first 40: search_discogs with type release. ${ONE}`,
    {
      master_id: id("master release", "13814"),
      url: url("master"),
    },
    post("master"),
  );

  server.tool(
    "get_discogs_release_listings",
    `The marketplace offers for one Discogs release, as its For Sale page lists them, by release id or link: release_id, release_title, sort, page, per_page, filters, total, from, to, has_more, count, listings [{${OFFER}}], facets [{name (Price Range, Media Condition, Ships From, Currency, ...), values [{value, count}]}], notes. Prices are in each seller's own currency, as shown by Discogs. Sorts: listed_newest, listed_oldest, condition_best, condition_worst, seller_asc, seller_desc, price_asc, price_desc (default: Discogs' own order). Filters: ships_from, condition, currency. ${PRIVACY} An unknown release is a charged 404. ${ONE}`,
    {
      release_id: id("release", "249504"),
      url: url("release"),
      sort: z.enum(OFFER_SORTS).optional()
        .describe("listed_newest, listed_oldest, condition_best, condition_worst, seller_asc, seller_desc, price_asc or price_desc. Without it: Discogs' default order."),
      page: page(MAX_PAGE),
      per_page: perPage(),
      ships_from: text(60, "A seller country as Discogs writes it (e.g. United Kingdom, Germany, United States)."),
      condition: condition(),
      currency: z.enum(CURRENCIES).optional().describe(`Only offers priced in this seller currency: ${CURRENCIES.join(", ")}.`),
    },
    post("release-listings"),
  );

  server.tool(
    "get_discogs_listing",
    `One Discogs marketplace listing by id or link (/sell/item/<id>): ${LISTING}, release {${ROW_RELEASE}, format_summary, master_id, community {rating_average, rating_count}, for_sale_count, identifiers}, tracklist, seller_feedback_total, seller_recent_feedback [{rating, comment, date}], notes. The price is in the seller's currency with Discogs' own USD conversion of the shipping, as shown by Discogs. ${PRIVACY} A sold or removed listing is a charged 404. ${SLOW} ${ONE}`,
    {
      listing_id: id("marketplace listing", "3528577817"),
      url: url("marketplace listing (/sell/item/<id>)"),
    },
    post("listing"),
  );

  server.tool(
    "search_discogs_marketplace",
    `Search the Discogs marketplace (items for sale from every seller) by keywords and filters: format, condition (media grade), ships_from, style; sorts: price_asc, price_desc, listed_newest, listed_oldest (default: newest listings first). Returns the first 25 listings only, with the total: query, filters, sort, total, count, more_on_discogs, listings [{${LISTING}, price_usd (Discogs' own USD conversion), release {release_id, title, url, artists, released, country, format_summary, labels, image}}], facets [{name (currency, formatName, formatDescription, genre, style, mediaCondition, sleeveCondition, shipsFrom, shipsFromRegion, year, ...), values [{value, count}]}], price_buckets and year_buckets [{from, to, count}], notes. Later pages are not available: narrow with filters, or use get_discogs_release_listings for every offer on one release. Send a query or at least one filter. ${PRIVACY} ${SLOW} ${ONE}`,
    {
      query: text(200, "Keywords (artist, title, label, catalogue number). Example: miles davis kind of blue."),
      format: text(60, "A format as Discogs lists it (e.g. Vinyl, CD, Cassette)."),
      condition: condition(),
      ships_from: text(60, "A seller country as Discogs writes it (e.g. United States)."),
      style: text(60, "A style as Discogs lists it (e.g. Techno)."),
      sort: z.enum(MARKETPLACE_SORTS).optional()
        .describe("price_asc, price_desc, listed_newest or listed_oldest. Without it: newest listings first."),
    },
    post("marketplace-search"),
  );

  server.tool(
    "get_discogs_artist",
    `One Discogs artist by id or link: artist_id, name, real_name, url, profile, urls, name_variations, aliases, groups, members [{artist_id, name, active}], image, image_count, marketplace {for_sale_count}, discography_stats {releases, appearances, unofficial, credits {count, types [{value, count}]}}, discography_total, discography_count, discography [{release_type, versions_count, release {${ROW_RELEASE}}}] (the first 25 main releases only, oldest first), discography_formats, videos, notes. Discography past the first 25: search_discogs with type release. ${ONE}`,
    {
      artist_id: id("artist", "125246"),
      url: url("artist"),
    },
    post("artist"),
  );

  server.tool(
    "get_discogs_label",
    `One Discogs label by id or link: label_id, name, url, profile, contact_info, manufacturer_contact, manufacturer_eu_contact (the label's business contacts as Discogs lists them), parent_label, sub_labels [{label_id, name}], urls, data_quality, image, image_count, marketplace {for_sale_count}, releases_total, releases_count, releases [{catalog_number, versions_count, release {${ROW_RELEASE}}}] (the first 25 by catalogue number only), facets {country, format, genre, role, year}, reviews_count, notes. Releases past the first 25: search_discogs with type release. ${ONE}`,
    {
      label_id: id("label", "281"),
      url: url("label"),
    },
    post("label"),
  );

  server.tool(
    "get_discogs_seller",
    `A Discogs seller's storefront by username: username, seller_id, rating_percent, ratings_count, payment_methods, ships_from, business_seller, business_name and business_id (from the Business Seller block Discogs shows for registered traders), inventory_total, sort, page, per_page, filters (format, genre, style), from, to, has_more, count, listings [{${OFFER}}], facets [{name (Format, Price Range, Genre, Style, Format Description, Media Condition, Year), values [{value, count}]}], notes. Prices are in the seller's own currency, as shown by Discogs. No avatar, location, street address, phone or seller terms. An unknown seller is a charged 404. ${ONE}`,
    {
      username: username(),
      sort: z.enum(SELLER_SORTS).optional()
        .describe("listed_newest, listed_oldest, condition_best, condition_worst, artist_asc, artist_desc, title_asc, title_desc, label_asc, label_desc, seller_asc, seller_desc, price_asc or price_desc."),
      page: page(MAX_PAGE),
      per_page: perPage(),
      format: text(60, "A format from the storefront's facets (e.g. Vinyl, CD)."),
      genre: text(60, "A genre from the storefront's facets (e.g. Electronic)."),
      style: text(60, "A style from the storefront's facets (e.g. House)."),
    },
    post("seller"),
  );

  server.tool(
    "get_discogs_seller_feedback",
    `A Discogs seller's feedback by username, optionally one rating (positive, neutral, negative), 50 per page: username, seller_id, rating_percent, ratings_count, payment_methods, ships_from, joined, joined_text, counts {all, positive, neutral, negative}, recent {positive, neutral, negative: {months_3, months_6, months_12}} (the unfiltered view), rating_filter, page, total, from, to, has_more, count, feedback [{rating, order_date, order_date_text, item_count, comment, feedback_date, feedback_date_text}], notes. There is no period filter. Buyer usernames and buyer ratings are never returned. An unknown seller is a charged 404. ${ONE}`,
    {
      username: username(),
      rating: z.enum(RATINGS).optional().describe("positive, neutral or negative. Without it: all feedback."),
      page: page(MAX_PAGE, `Page (1-${MAX_PAGE}), 50 rows each.`),
    },
    post("seller-feedback"),
  );
}
