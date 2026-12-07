import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/partycity.ts: Party City (partycity.com), an online store, US only, USD, with pickup
// at franchise stores and Party City at Staples locations. 1 credit per tool. Rules the backend enforces and zod here
// does not: product and reviews need one of handle or url; pickup needs variant_id, or handle / url (sku goes with
// handle or url only); collection_products refuses limit together with sort; stores needs exactly one of zip, state
// (city goes with state) or url, and radius goes with zip; at most 6 filter keys. No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const SEARCH_SORTS = ["relevance", "price_asc", "price_desc"] as const;
const COLLECTION_SORTS = ["manual", "best-selling", "title-ascending", "title-descending", "price-ascending", "price-descending", "created-ascending", "created-descending"] as const;
const SEARCH_MAX_PAGE = 42;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE =
  "Party City (partycity.com): an online store, US only, prices in USD, with pickup at franchise stores and Party City at Staples locations.";
const PRICES =
  "Prices and compare_at_price (the store's own struck-through price, never a saving Scavio computed) are as shown by Party City; available is the online availability as shown (true or false, no unit counts).";
const ROW = "position, product_id, variant_id, handle, title, variant_title, vendor, product_type, sku, price, currency, image, url";
const FULL_ROW =
  "position, id, handle, title, vendor, product_type, tags, url, available, currency, price_min, price_max, compare_at_price_min, compare_at_price_max, published_at, created_at, updated_at, image, image_count, options, variant_count, variants [{id, title, options, sku, available, price, compare_at_price, grams, requires_shipping, taxable}]";

const handle = z.string().min(1).max(255).optional()
  .describe("A product handle, as in its link (/products/<handle>): products[].handle of search_partycity, e.g. modern-birthday-latex-balloons-15ct. Send handle or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a Party City product link, e.g. https://www.partycity.com/products/modern-birthday-latex-balloons-15ct.");

export function registerPartycityTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/partycity/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_partycity",
    `Party City's own product search on ${SITE} Sorts (relevance, price_asc, price_desc), in_stock and facet filters (occasion, themes, characters, color, material and more, from facets), 24 per page. Returns query, page, page_size, sort, in_stock, filters, total (the count the site states), count, has_more, products [{${ROW}}] (one row per product with the variant the page shows), facets [{key, label, options [{value, label, count, selected}]}], notes. The search reaches about the first 1,000 results. ${PRICES} Answers take 4 to 10 s. ${ONE}`,
    {
      query: z.string().min(1).max(200).describe("Keywords, as typed in Party City's search box, e.g. birthday balloons."),
      page: z.number().int().min(1).max(SEARCH_MAX_PAGE).optional().describe(`Page, 1-${SEARCH_MAX_PAGE}, 24 per page.`),
      sort: z.enum(SEARCH_SORTS).optional().describe("relevance (default), price_asc or price_desc."),
      in_stock: z.boolean().optional().describe("true: only products the site shows as in stock online."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(120), z.array(z.string().min(1).max(120)).min(1).max(5)])).optional()
        .describe("Facet filters as facet key to one value or up to 5 values, keys and values from facets[] of an answer (occasion, themes, characters, birthday_themes, milestone_birthday, holidays, guest_count, balloons_by_type, product_category, product_type, gender, size, sport, accessories, color, material), up to 6 keys, e.g. {\"occasion\": \"Birthday Party\"}. color takes the option's value from facets (a number, e.g. \"1\" for Black)."),
    },
    post("search"),
  );

  server.tool(
    "get_partycity_suggestions",
    `The search box's suggestions on ${SITE} Returns query, limit, count, products [{position, id, handle, title, vendor, product_type, available, price, price_min, price_max, compare_at_price_min, compare_at_price_max, image, url}], collections [{position, id, handle, title, url}], queries [{position, text}], notes. Up to 10 of each, no paging; they match mostly on titles, so they are narrower than search_partycity. ${PRICES} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("What has been typed so far, e.g. plate."),
      limit: z.number().int().min(1).max(10).optional().describe("Suggestions per type, 1-10 (default 10)."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_partycity_product",
    `One product by handle or link on ${SITE} Returns requested_handle, product {id, handle, title, url, vendor, product_type, tags, description, available, currency, price_min, price_max, compare_at_price_min, compare_at_price_max, created_at, published_at, updated_at, options, images [{src, width, height, alt}], variant_count, variants [{id, title, options, sku, barcode, available, price, compare_at_price, currency, weight, weight_unit, grams, requires_shipping, taxable, quantity_rule, image_id}]}, notes. sku is Party City's item number; barcode the UPC where listed. variants[].id goes to get_partycity_pickup. ${PRICES} Not included: franchise store prices and per-store stock. An unknown handle is a charged 404. ${ONE}`,
    { handle, url: productUrl },
    post("product"),
  );

  server.tool(
    "get_partycity_collections",
    `Party City's published collections (categories, themes, occasions, characters) with their product counts, in the store's own order, on ${SITE} Returns page, limit, count, has_more, collections [{position, id, handle, title, url, description, products_count, published_at, updated_at, image}], notes. products_count is the store's own figure and can be higher than what the collection lists. A handle goes to get_partycity_collection_products. ${ONE}`,
    {
      page: z.number().int().min(1).max(100).optional().describe("Page, from 1."),
      limit: z.number().int().min(1).max(250).optional().describe("Collections per page, 1-250 (default 250: every collection in one answer)."),
    },
    post("collections"),
  );

  server.tool(
    "get_partycity_collection_products",
    `One collection's products by handle on ${SITE} Without sort: the collection's default order, up to 250 per page (limit), full rows [{${FULL_ROW}}]. With sort (${COLLECTION_SORTS.join(", ")}): the site's own collection page in that order, the site's own page size (36 rows when measured), one row per product with the variant the page shows [{${ROW}}]; ask the next page until one comes back empty. Returns handle, collection {id, title}, order, page, page_size, count, has_more, products, notes. ${PRICES} An unknown collection is a charged 404. Answers take 2 to 15 s; allow a client timeout of 180 s. ${ONE}`,
    {
      handle: z.string().min(1).max(255).describe("A collection handle: collections[].handle of get_partycity_collections, or /collections/<handle> in a link, e.g. balloons."),
      sort: z.enum(COLLECTION_SORTS).optional()
        .describe(`Order: ${COLLECTION_SORTS.join(", ")} (manual is the collection's featured order). Without sort: the collection's default order with limit per page.`),
      page: z.number().int().min(1).max(100).optional().describe("Page, from 1."),
      limit: z.number().int().min(1).max(250).optional()
        .describe("Without sort only: rows per page, 1-250 (default 50). With sort the site's own page size applies (36 when measured); sending both is refused."),
    },
    post("collection-products"),
  );

  server.tool(
    "get_partycity_pickup",
    `Store pickup for one variant on ${SITE} The franchise stores Party City lists for pickup of the variant, each with the site's own availability text. Returns variant_id, handle, sku, product_title, variant_text, pickup_offered, count, stores [{position, name, pickup_available, availability_text, address_lines, city, state, postal_code, country, phone}], notes. availability_text is the site's own words (e.g. "Pickup available, usually ready within 2 hours"); pickup_available is read from it (null where the site shows none). The site orders the list by the visitor's location, so the order carries no meaning. No unit counts or store prices. Phones are the stores' business lines. An unknown variant or product is a charged 404. ${ONE}`,
    {
      variant_id: z.string().regex(/^\d{6,20}$/).optional()
        .describe("A variant id: product.variants[].id of get_partycity_product, or products[].variant_id of search_partycity, e.g. 52439124738327. Send variant_id, or handle / url."),
      handle: z.string().min(1).max(255).optional()
        .describe("Or a product handle (with sku to pick a variant; default the first variant), e.g. 34in-number-balloon."),
      url: productUrl,
      sku: z.string().min(1).max(60).optional()
        .describe("With handle or url: the variant's sku (product.variants[].sku), e.g. AM1100055-19-NS."),
    },
    post("pickup"),
  );

  server.tool(
    "get_partycity_stores",
    `Locations from Party City's store locator (Party City at Staples shop-in-shops and franchise stores) on ${SITE} Send one of: zip (the locations of the 3 nearest locator cities in the ZIP's state within radius, nearest first; locations across a state line are not included, send that state), state (its cities [{name, city, url, latitude, longitude}]), state + city, or a locator state, city or store page link. Returns zip, state, city, radius_mi, count, stores [{store_id, name, listing_name, store_types, address_lines, city, state, postal_code, country, latitude, longitude, phone, hours [{day, open, close}], hours_note, services, open_date, url, distance_mi (zip only)}] or cities, notes. Hours are the weekly hours the locator publishes (24-hour clock, local time); phones are the stores' business lines. Store pickup for online orders is at franchise stores (get_partycity_pickup). An unknown state or city is a charged 404. Answers take 3 to 15 s; allow a client timeout of 180 s. ${ONE}`,
    {
      zip: z.string().min(5).max(10).optional().describe("A 5-digit US ZIP code, e.g. 75201."),
      radius: z.union([z.literal(10), z.literal(25), z.literal(50), z.literal(100)]).optional()
        .describe("With zip: miles, 10, 25, 50 (default) or 100."),
      state: z.string().length(2).optional().describe("Or a 2-letter US state: its cities. With city: that city's locations."),
      city: z.string().min(2).max(60).optional().describe("With state: one city's locations, e.g. Dallas."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a store locator state, city or store page link, e.g. https://stores.partycity.com/us/tx/dallas/."),
    },
    post("stores"),
  );

  server.tool(
    "get_partycity_reviews",
    `A product's rating summary and its first 5 reviews (newest first) on ${SITE} Returns handle, product_id, review_count, average_rating, star_distribution, page, per_page, has_more, count, reviews [{position, review_id, rating, title, text, created_at, verified_buyer, incentivized, votes_up, votes_down, variant, image_count, language, store_reply {text, created_at}}], notes. First page only. No reviewer names, locations or photos. Slow: answers take 10 to 40 s; allow a client timeout of 180 s. An unknown handle is a charged 404. ${ONE}`,
    { handle, url: productUrl },
    post("reviews"),
  );

  server.tool(
    "get_partycity_deals",
    `Party City's current promotions from its coupons and deals page on ${SITE} Returns count, deals [{position, title, terms, valid_text, links [{text, collection_handle, url}]}], notes. Terms and dates are the site's own words (valid_text verbatim, null where the terms state none); Scavio computes no savings. A collection_handle goes to get_partycity_collection_products. Takes no input. ${ONE}`,
    {},
    post("deals"),
  );
}
