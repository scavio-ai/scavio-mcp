import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/journeys.ts: Journeys and Journeys Kidz (journeys.com, the US store), US only, USD.
// 1 credit per tool. Rules the backend enforces and zod here does not: category needs exactly one of path or url,
// brand exactly one of brand or url, store exactly one of slug or url; product, store_stock and reviews need handle or
// url (if both, the same product); filters are {facet name: value or [values]}, names as an answer's
// facets[].attribute gives them (e.g. brand, gender, womens-sizes, product-type; "Product Type" = product-type; not a
// fixed list), at most 8 names and 10 values each; a value is the plain text facets[].options[].value shows (e.g.
// $50 - $75, casual shoes), case ignored, a URL-encoded value accepted too, and may NOT contain a comma (the site
// splits on commas: send several values as an array). state must be one of the directory's codes (50 states without
// DC, plus PR). No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "newest", "best_sellers", "price_desc", "price_asc"] as const;
const MAX_PAGE = 100;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Journeys and Journeys Kidz (journeys.com, the US store), US only, prices in USD.";
const ECHO = "store, country (us), currency (USD)";
const PRICES =
  "price is the price as shown by Journeys and list_price the list price it shows next to it (the same when the item is not marked down); on_sale is the site's own flag. Scavio computes no discount or saving.";
const FIGURES =
  "quantity (the site's own stock quantity for the style, all sizes together) and times_bought (the site's own popularity figure for the style) are Journeys' own figures exactly as its grid gives them, never derived or totalled by Scavio.";
const ITEM =
  "style_id, name, brand, handle, url, price, list_price, on_sale, quantity, times_bought, rating, review_count, badges, map_pricing, genders, image, alt_image, colors [{style_id, name, color, handle, url, price, list_price}]";
const GRID = `filters, sort, site_sort, page, site_page, page_size (48), total, total_pages, has_more, count, items [{${ITEM}}], applied_filters (the site's own echo of the refinements it applied; a value it ignored gets a note), facets [{attribute, label, options [{value, label, count, selected}]}] (count is the site's own), sorts [{sort, label, selected}], notes`;
const SLOW = "A page can take 20 s or more. Allow a client timeout of 180 s.";

const country = z.enum(["us"]).optional().describe("us (default): the Journeys US store (journeys.com), prices in USD. No other market is offered.");
const kidz = z.boolean().optional().describe("true: the Journeys Kidz section of the site.");
const filterText = z.string().min(1).max(120).regex(/^[^,]+$/, "A filter value may not contain a comma: send several values as an array.");
const filterValue = z.union([filterText, z.array(filterText).min(1).max(10)]);
const handle = z.string().regex(/^\s*[A-Za-z0-9][A-Za-z0-9-]{0,200}-\d{4,9}\s*$/).optional()
  .describe("The product's handle as the site links it: its slug and style id (items[].handle of search, category or brand), e.g. vans-old-skool-skate-shoe-black-498066. The style id alone does not open a product page. Send handle or url.");
const productUrl = z.string().min(20).max(600).optional()
  .describe("Or a product link, e.g. https://www.journeys.com/product/vans-old-skool-skate-shoe-black-498066 (a /kidz/product/ link too).");

const gridFields = {
  country,
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), newest, best_sellers, price_desc or price_asc (the site's five sorts)."),
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE} (48 items a page).`),
  page_size: z.literal(48).optional().describe("Always 48 (the site's fixed page size); any other value is refused."),
  filters: z.record(z.string(), filterValue).optional()
    .describe('The grid\'s own refinements: an answer\'s facets[].attribute (e.g. brand, brand-style, gender, womens-sizes, mens-sizes, color, price, product-type, style) to one options[].value or an array of up to 10 values, at most 8 names, e.g. {"price": "$50 - $75", "product-type": ["casual shoes", "sneakers"]}. Each value is the plain text options[].value shows (case ignored; a URL-encoded value is accepted too). A value may not contain a comma (the site splits on commas): send several values as an array. Several values of one name match any of them. The same value works on search, category and brand.'),
};

export function registerJourneysTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/journeys/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_journeys",
    `Keyword search on ${SITE} 48 items a page, the site's five sorts, filters as facet names from an answer's facets; kidz searches the Journeys Kidz section. A keyword the site answers with one of its category or brand pages returns that page's items, named in landing_page. Returns ${ECHO}, query, kidz, landing_page, ${GRID}. ${PRICES} ${FIGURES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. dr martens. Required."),
      kidz,
      ...gridFields,
    },
    post("search"),
  );

  server.tool(
    "get_journeys_category",
    `The items of one category page (products, collections, women, men, or the Kidz section's pages) on ${SITE} Same filters, sorts and paging as search_journeys. Returns ${ECHO}, path, url, kidz, ${GRID}. ${PRICES} ${FIGURES} A path that is not a category page is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(3).max(200).optional()
        .describe("A category path as the site links it: /products/<slug>, /collections/<slug>, /women/<slug>, /men/<slug>, or the Kidz section's /kidz/products|collections|girls|boys/<slug>, e.g. /products/mens-sale-shoes. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.journeys.com/products/mens-sale-shoes (its own filters, page and sort are kept unless you send your own)."),
      ...gridFields,
    },
    post("category"),
  );

  server.tool(
    "get_journeys_brand",
    `The items of one brand page on ${SITE} Same filters, sorts and paging as search_journeys. Returns ${ECHO}, brand, path, url, kidz, ${GRID}. ${PRICES} ${FIGURES} A brand without a page is a charged 404. ${SLOW} ${ONE}`,
    {
      brand: z.string().min(1).max(80).optional()
        .describe("The brand page's slug as the site links it, e.g. vans, dr-martens or new-balance. Send brand or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a brand link, e.g. https://www.journeys.com/brand/vans or https://www.journeys.com/kidz/brand/nike (its own filters, page and sort are kept unless you send your own)."),
      kidz,
      ...gridFields,
    },
    post("brand"),
  );

  server.tool(
    "get_journeys_product",
    `One product as its page shows it on ${SITE} Returns ${ECHO}, requested_handle, style_id, name, brand, department, color, material, handle, url, price, list_price, min_price, max_price, promo_text, badges, rating, review_count, purchasable, no_longer_available, free_shipping, returnable, map_pricing, attributes [{name, value}], bullets, images, sizes [{sku, sku_id, size, size_short, size_code, upc, price, list_price, in_stock_units, warehouse_units, on_order_units, backorder_date, availability}], related_colors [{style_id, name, color, handle, url, price, list_price}], notes. ${PRICES} in_stock_units, warehouse_units and on_order_units are the site's own inventory figures for the size exactly as its product record gives them, never derived or totalled by Scavio; backorder_date is the site's own date when it gives one. Send a size (or its sku_id) to get_journeys_store_stock. A dead handle is a charged 404. ${ONE}`,
    { handle, url: productUrl, kidz, country },
    post("product"),
  );

  server.tool(
    "get_journeys_store_stock",
    `The exact units of one size at the nearby stores the site's own pickup check shows for a US ZIP code, nearest first, on ${SITE} Returns ${ECHO}, style_id, handle, requested_size, size, sku_id, zip, count, stores_with_units, stores [{store_number, name, banner, mall, address, city, state, postal_code, country, phone, latitude, longitude, distance_miles, units, pickup_available, ship_to_store_available, availability_checked, hours [{day, opens, closes}]}], notes. units is the site's own figure for the size at that store; phone is the store's published phone. The site leaves out stores in Puerto Rico, Hawaii and Alaska from this check. A size the product does not offer is a charged 404 that lists its sizes. This check takes about 15 to 45 s and can take over a minute, and the site sometimes refuses its own store check: Scavio retries, otherwise the call fails and is not charged. Allow a client timeout of 180 s. ${ONE}`,
    {
      handle,
      url: productUrl,
      kidz,
      size: z.string().min(1).max(40)
        .describe("The size as the product's size picker shows it (sizes[].size of get_journeys_product, e.g. Mens 8/Womens 9.5 or Womens 7), its short value, or its size id (sizes[].sku_id). Required."),
      zip: z.string().regex(/^\s*\d{5}(?:-\d{4})?\s*$/).describe("A 5-digit US ZIP code, e.g. 90210: the stores near it. Required."),
      country,
    },
    post("store-stock"),
  );

  server.tool(
    "get_journeys_stores",
    `Every store the site's directory lists for a state (Journeys, Journeys Kidz, SHI by Journeys and Underground by Journeys stores), in the site's own order, on ${SITE} Returns ${ECHO}, state, count, stores [{store_number, name, banner, slug, url, mall, address, city, state, postal_code, country, phone, latitude, longitude}], notes. phone is the store's published phone. Send a slug to get_journeys_store for its hours. ${ONE}`,
    {
      state: z.string().regex(/^\s*[A-Za-z]{2}\s*$/)
        .describe("A two-letter code the site's store directory lists, e.g. tn: the 50 states without DC, plus pr. Required."),
      country,
    },
    post("stores"),
  );

  server.tool(
    "get_journeys_store",
    `One store as its page shows it on ${SITE} Returns store, currency (USD), store_number, name, title, banner, slug, url, mall, address, city, state, postal_code, country, phone, latitude, longitude, hours [{day, opens, closes}], image, notes. phone is the store's published phone; hours are the weekly hours as shown (holiday hours can differ). A dead slug is a charged 404. ${ONE}`,
    {
      slug: z.string().min(2).max(120).optional()
        .describe("A store's slug (stores[].slug of get_journeys_stores), e.g. journeys-tanger-outlets-nashville. Send slug or url, not both."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a store link, e.g. https://www.journeys.com/store/journeys-tanger-outlets-nashville."),
      country,
    },
    post("store"),
  );

  server.tool(
    "get_journeys_suggestions",
    `The search box's own suggestions, in its order, on ${SITE} Returns ${ECHO}, query, kidz, count, terms (send one to search_journeys), products [{style_id, name, brand, handle, url, price, list_price, on_sale, image}] (send a handle to get_journeys_product), notes. kidz asks the Journeys Kidz search box. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(60).describe("What has been typed so far, e.g. nik. Required."),
      kidz,
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_journeys_reviews",
    `A product's review rollup and the reviews of the widget's first page only (the 5 newest; later pages are not offered) on ${SITE} Returns ${ECHO}, style_id, handle, page_id, total, newest_first, rollup {average_rating, rating_count, review_count, recommended_ratio, rating_histogram, properties [{name, values [{label, count}]}]} (fit, comfort and quality where shown; the rollup can span every color of the style), count, reviews [{review_id, rating, headline, comments, created_at, bottom_line, properties, verified_buyer, staff_reviewer, helpful_votes, not_helpful_votes, photo_count}], notes. Reviewer names and locations are never returned. Ratings and texts are as shown by Journeys. ${SLOW} ${ONE}`,
    { handle, url: productUrl, kidz, country },
    post("reviews"),
  );
}
