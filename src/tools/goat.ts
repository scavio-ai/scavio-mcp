import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/goat.ts: GOAT (goat.com, the sneaker and apparel marketplace; one global catalogue,
// product text in English, prices in the market currency chosen by country / currency). 1 credit a call;
// get_goat_product 2; get_goat_countries 0. Rules the backend enforces and zod here does not: product takes product_id,
// slug or url. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Lowest asks, instant-ship
// lowest prices, last sales and recent sales are returned as shown by GOAT; Scavio computes none.

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "KRW", "CNY", "HKD", "TWD", "SGD", "MYR", "PHP", "MXN"] as const;
const CONDITIONS = "new_no_defects, new_with_defects, used, goat_clean";
const GENDERS = "men, women, youth, infant";

const BILL = "Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const MARKET = `Prices are as shown by GOAT in the market currency chosen by country and currency (${CURRENCIES.join(", ")}); Scavio computes none.`;
const ITEM = "position, id (the input of get_goat_product, prices and related), slug (the input of get_goat_sales), name, brand, silhouette, category, product_type, gender, release_date, status, in_stock, under_retail, activities, tags, image, retail_price, lowest_price, instant_ship_lowest_price, lowest_price_size, currency";
const PRICE_ROW = "size, size_value, shoe_condition, box_condition, lowest_price, lowest_price_usd, instant_ship_lowest_price, instant_ship_lowest_price_usd, last_sold_price, last_sold_price_usd, stock_status, currency";

const slugOrList = (description: string) =>
  z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).max(10)]).optional().describe(description);
const country = () =>
  z.string().min(2).max(2).optional()
    .describe("The market: a 2-letter country code as GOAT lists it (get_goat_countries; Britain is UK, GB is accepted). Default US.");
const currency = () =>
  z.enum(CURRENCIES).optional()
    .describe(`The display currency: ${CURRENCIES.join(", ")}. Default: the country's currency in GOAT's list.`);
const productId = (description: string) => z.union([z.string().regex(/^\d{1,10}$/), z.number().int().positive()]).describe(description);

export function registerGoatTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/goat/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_goat",
    `Search GOAT (goat.com, the sneaker and apparel marketplace; one global catalogue, product text in English). Scavio fetches the public GOAT page on request; GOAT publishes no public API. By keywords or style code (sku), sorted popular, newest_release, price_asc or price_desc, with filters: condition, brand, category, product_type, gender, color, year, size, price_min / price_max (US dollars), instant_ship, under_retail, collection. Without query or sku the filters browse the whole catalogue. ${MARKET} Returns country, currency, query, sku, sort, filters, total (GOAT's count, capped at 10000), page, page_size (12), count, has_more, items [{${ITEM}}], facets {brands, categories, genders, conditions, colors, years, price_min, price_max, instant_ship_count, under_retail_count}, notes. No match is an empty list. ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords, as typed in the GOAT search box. Example: jordan 4."),
      sku: z.string().min(1).max(40).optional()
        .describe("A style code (SKU), instead of query. Example: IX8180 001."),
      sort: z.enum(["popular", "newest_release", "price_asc", "price_desc"]).optional()
        .describe("popular (default), newest_release (release date, newest first; with year, upcoming releases), price_asc or price_desc."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (1-100), 12 products per page."),
      condition: slugOrList(`One or more of ${CONDITIONS}.`),
      brand: slugOrList("One or more brand slugs (get_goat_brands brands[].slug, e.g. nike, air-jordan, new-balance)."),
      category: slugOrList("One or more category slugs (get_goat_categories categories[].slug: footwear, apparel, accessories, bags, ...)."),
      product_type: slugOrList("One or more product type slugs (categories[].product_types[].slug: sneakers, boots, tops, bottoms, ...)."),
      gender: slugOrList(`One or more of ${GENDERS}.`),
      color: slugOrList("One or more color slugs (black, white, grey, multi-color, ...; get_goat_categories colors[].value)."),
      year: z.union([z.string().regex(/^\d{4}$/), z.number().int(), z.array(z.union([z.string().regex(/^\d{4}$/), z.number().int()])).max(10)]).optional()
        .describe("One or more release years (e.g. 2025; a coming year with sort newest_release lists upcoming releases)."),
      size: z.union([z.string().min(1).max(60), z.number(), z.array(z.union([z.string().min(1).max(60), z.number()])).max(10)]).optional()
        .describe("A US shoe size (e.g. 10 or 10.5; the men's run unless one gender is filtered) or a size key from get_goat_categories (sizes[].genders[].sizes[].key, e.g. universal_tops_men_m). With a size, lowest_price is for that size."),
      price_min: z.number().min(0).max(1_000_000).optional()
        .describe("Lowest price, in US dollars (GOAT's price filter is in USD whatever the display currency)."),
      price_max: z.number().min(0).max(1_000_000).optional()
        .describe("Highest price, in US dollars."),
      instant_ship: z.boolean().optional()
        .describe("true: restrict to products GOAT shows with an instant-ship price."),
      under_retail: z.boolean().optional()
        .describe("true: restrict to products GOAT flags as under retail."),
      collection: z.string().min(1).max(80).optional()
        .describe("A GOAT collection slug (e.g. just-dropped, most-wanted-new, new-arrivals-apparel)."),
      country: country(),
      currency: currency(),
    },
    post("search"),
  );

  server.tool(
    "get_goat_product",
    `One GOAT product by product_id, slug or goat.com link: country, currency, requested, id, slug, name, nickname, sku, brand, silhouette, designer, colorway, color, gender, release_date, season, midsole, upper_material, category, product_type, taxonomy, status, availability_restricted, size_unit, size_options [{size, value}], retail_price, retail_price_currency, description (plain text, up to 1,000 characters), images, prices_read, count, in_stock_count, prices [{${PRICE_ROW}}] (one row per size x shoe condition x box condition, as GOAT's product page shows it in its size and condition picker; conditions and stock status in GOAT's own codes, e.g. new_no_defects, used, good_condition, no_original_box, single_in_stock, not_in_stock; a price is null where GOAT shows none; *_usd is GOAT's own US dollar figure), notes. ${MARKET} An unknown product is a charged 404 (1 credit). 2 credits (1 when the size prices do not answer and the catalogue is returned without them, prices_read false). ${BILL} Allow a client timeout of at least 120 s.`,
    {
      product_id: productId("A GOAT product id (search_goat items[].id). Example: 1730008.").optional(),
      slug: z.string().min(1).max(200).optional()
        .describe("A GOAT product slug (search_goat items[].slug), instead of product_id. Example: air-jordan-4-retro-og-bred-2026-ix8180-001."),
      url: z.string().min(1).max(400).optional()
        .describe("A goat.com product link, instead of product_id or slug."),
      country: country(),
      currency: currency(),
    },
    post("product"),
  );

  server.tool(
    "get_goat_prices",
    `The size prices of one GOAT product, as its product page shows them (the size and condition picker): one row per size x shoe condition x box condition with the lowest ask, the instant-ship lowest and the last sale, and the stock status, in GOAT's own codes (e.g. new_no_defects, used, good_condition, no_original_box, single_in_stock, not_in_stock); a price is null where GOAT shows none; *_usd is GOAT's own US dollar figure. ${MARKET} Returns country, currency, product_id, count, in_stock_count, prices [{${PRICE_ROW}}], notes. An unknown id is a charged 404. ${ONE}`,
    {
      product_id: productId("A GOAT product id (search_goat items[].id or get_goat_product id). Example: 1068308."),
      country: country(),
      currency: currency(),
    },
    post("prices"),
  );

  server.tool(
    "get_goat_sales",
    `A GOAT product's recent purchases, as its page shows them, newest first, 20 per page: slug, cursor, currency (USD: GOAT shows recent sales in US dollars in every market), count, has_more, next_cursor (the cursor of the next, older page), sales [{position, price, subtotal (GOAT's subtotal for the purchase), currency, size, size_value, purchased_at}], notes. No buyer data is returned. An unknown slug is a charged 404. ${ONE}`,
    {
      slug: z.string().min(1).max(400)
        .describe("A GOAT product slug (search_goat items[].slug) or a goat.com product link. Example: 990v6-made-in-usa-castlerock-m990gl6."),
      cursor: z.string().min(1).max(2000).optional()
        .describe("next_cursor of the previous page, for older sales."),
    },
    post("sales"),
  );

  server.tool(
    "get_goat_brands",
    `The brands GOAT lists, with GOAT's product count for each, optionally for a query or category: query, category, count, brands [{slug (the search_goat brand filter), name, count}], notes. ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Restrict to brands with products matching these keywords. Example: supreme."),
      category: slugOrList("Restrict to brands in these categories (get_goat_categories categories[].slug). Example: [\"apparel\"]."),
      country: country(),
      currency: currency(),
    },
    post("brands"),
  );

  server.tool(
    "get_goat_categories",
    `GOAT's category tree (category > product type > activity) with GOAT's product counts, optionally for a query or brand: query, brand, total (capped at 10000), count, categories [{slug, name, count, product_types [{slug, name, count, activities [{slug, name, count}]}]}], sizes [{group, genders [{gender, sizes [{size, key (the search_goat size filter), count}]}]}], genders, conditions, colors, years [{value, label, count}], notes. The slugs and values are the search_goat filter values. ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Counts for products matching these keywords. Example: dunk low."),
      brand: slugOrList("Counts for these brands (get_goat_brands brands[].slug). Example: [\"nike\"]."),
      country: country(),
      currency: currency(),
    },
    post("categories"),
  );

  server.tool(
    "get_goat_related",
    `The products GOAT recommends on one product's page (up to 8): country, currency, product_id, count, items [{position, id, slug, name, sku, brand, colorway, color, release_date, category, product_type, retail_price (as GOAT shows it), currency, image}], notes. Lowest asks are not part of this list (call get_goat_prices with an id). An unknown id is a charged 404. ${ONE}`,
    {
      product_id: productId("A GOAT product id (search_goat items[].id). Example: 1068308."),
      country: country(),
      currency: currency(),
    },
    post("related"),
  );

  server.tool(
    "get_goat_countries",
    "The countries and currencies GOAT lists (the values of country and currency on the other GOAT tools): count, currencies, countries [{code, name, currency, ships_to, tax_included}], notes. GOAT writes Britain as UK (GB is accepted). Served from GOAT's published list (captured 2026-12-05); no upstream call. 0 credits.",
    {
      ships_to: z.boolean().optional()
        .describe("true: restrict to the countries GOAT lists as shipped to."),
    },
    post("countries"),
  );
}
