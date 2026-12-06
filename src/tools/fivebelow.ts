import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/fivebelow.ts: Five Below (fivebelow.com), US only, USD, prices national. 1 credit
// per tool. Rules the backend enforces and zod here does not: product and store-stock need one of slug or url (both
// must name the same product); category needs exactly one of path or url; stores needs state (city goes with state) or
// a directory url, not both; store needs url, or state + city + store_id together; store-stock needs store_id with that
// store's own latitude and longitude (from get_fivebelow_store). No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SORTS = ["featured", "best_seller", "new_arrivals", "price_asc", "price_desc"] as const;
const MAX_PAGE = 42;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Five Below (fivebelow.com), US only, prices in USD.";
const ECHO = "retailer, country (us), currency (USD)";
const PRICES =
  "Prices are as shown by Five Below and national (one price online and for every store, no store price); the site shows no was or compare-at price: on_clearance is its own clearance flag and sticker its own multi-buy text (e.g. \"4 for $5\"), never applied by Scavio to a price.";
const ROW =
  "position, slug, name, url, department, class, price, price_max, currency, on_clearance, sticker, order_limit, avg_units_sold_past_7_days, avg_units_sold_past_14_days, pickup_eligible, local_delivery, in_stock_online, image, variant_count, variants [{sku, style, size, price, price_state, sticker, in_stock_online, image}]";
const LISTING =
  "total and the rows are Five Below's online listing (items available to ship); a store's own assortment is not part of the count. in_stock_online is a flag, not a unit count: exact units come from get_fivebelow_store_stock.";
const UNITS =
  "avg_units_sold_past_7_days / avg_units_sold_past_14_days: Five Below's own published average units sold over the past 7 / 14 days, as given by the site; Scavio derives nothing from them. A number, or null when the site gives none.";
const UNITS_ROWS = `${UNITS} A listing normally carries only the 7-day figure (avg_units_sold_past_14_days is then null); product has both.`;
const SLOW = "Answers take 10 to 40 s; allow a client timeout of 180 s.";

const slug = z.string().min(1).max(200).optional()
  .describe("A product slug: products[].slug of search_fivebelow or get_fivebelow_category, or the last part of a product link, e.g. bluetooth-elite-wireless-headphones-with-mic. Send slug or url.");
const productUrl = z.string().min(20).max(500).optional()
  .describe("Or a Five Below product link, e.g. https://www.fivebelow.com/products/bluetooth-elite-wireless-headphones-with-mic.");
const page = z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}, 24 per page.`);
const storeId = z.union([z.string().min(1).max(5), z.number().int().min(1).max(99999)]);

export function registerFivebelowTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/fivebelow/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_fivebelow",
    `Five Below's own product search on ${SITE} 24 per page in the site's order (the search page has no sort menu; for sorts use get_fivebelow_category). Returns ${ECHO}, query, redirected_to_category {name, path, url} (when the site answers a keyword with a category page: that category's products, first page), page, page_size, total, total_pages, has_more, count, products [{${ROW}}], facets [{name, values [{value, count}]}], notes. The search reaches about the first 1,000 results. ${LISTING} ${UNITS_ROWS} ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, as typed in Five Below's search box, e.g. headphones."),
      page,
    },
    post("search"),
  );

  server.tool(
    "get_fivebelow_category",
    `One category's products by path or link on ${SITE} 24 per page, in one of the category page's own sorts (${SORTS.join(", ")}). Returns ${ECHO}, path, url, name, sort, page, page_size, total, total_pages, has_more, count, products [{${ROW}}], facets [{name, values [{value, count}]}], notes. Clearance is a category: it lists the items the site marks on_clearance. ${LISTING} ${UNITS_ROWS} ${PRICES} An unknown path is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(1).max(300).optional()
        .describe("A category path: categories[].path of get_fivebelow_categories (the part of a category link after /categories/), e.g. tech/headphone-shop. Send path or url."),
      url: z.string().min(20).max(500).optional()
        .describe("Or a Five Below category link, e.g. https://www.fivebelow.com/categories/tech/headphone-shop."),
      page,
      sort: z.enum(SORTS).optional()
        .describe("featured (default), best_seller, new_arrivals, price_asc or price_desc: the category page's own sort menu."),
    },
    post("category"),
  );

  server.tool(
    "get_fivebelow_categories",
    `Five Below's category map as its category pages list it on ${SITE} Returns ${ECHO}, count, categories [{path, name (with its parents), title, level, parent_path, url, featured_page}], notes. Send a path to get_fivebelow_category. Takes no input. ${ONE}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_fivebelow_product",
    `One product by slug or link on ${SITE} Returns ${ECHO}, requested_slug, product {slug, name, url, brand, department, sub_department, class, style_number, price_min, price_max, currency, on_clearance, avg_units_sold_past_7_days, avg_units_sold_past_14_days, description (the product's bullet points as plain text), categories [{name, level}], variant_count, variants [{sku, upc, price, currency, color, style, size, product_state, price_state, on_clearance, sticker, order_limit, release_date, pickup_eligible, local_delivery, age, flavor, images}]}, notes. sku is Five Below's item number; order_limit the most per order. ${UNITS} ${PRICES} Not offered: reviews and questions (the site has none), a weekly ad, store prices. The slug goes to get_fivebelow_store_stock. An unknown slug is a charged 404. ${ONE}`,
    { slug, url: productUrl },
    post("product"),
  );

  server.tool(
    "get_fivebelow_store_stock",
    `Exact units per SKU of one product at one Five Below store and at the online ship center, as Five Below's product page shows them, on ${SITE} Two steps: get_fivebelow_stores (state + city) gives store_id and url, get_fivebelow_store gives that store's latitude and longitude; send them here with the product slug. Returns ${ECHO}, product {slug, name, url, style_number}, store {store_id, name, address_line, city, state, postal_code, country, phone, latitude, longitude, pickup_eligible, same_day_delivery, timezone, url}, ship_center {id, name}, count, variants [{sku, color, style, size, price, store_units, store_in_stock, ship_center_units, ship_center_in_stock}], notes. store_units and ship_center_units are the units the page shows at the time of the request (null: the page gave no figure for that SKU). One store per request; stores near a ZIP code are not offered. An unknown slug is a charged 404; coordinates for which the site answers another store are a charged 404 naming that store (send the store's own latitude and longitude from get_fivebelow_store). ${SLOW} ${ONE}`,
    {
      slug,
      url: productUrl,
      store_id: storeId.describe("A store number: store.store_id of get_fivebelow_store (or stores[].store_id), e.g. 8116."),
      latitude: z.number().min(17).max(72).describe("The store's latitude: store.latitude of get_fivebelow_store, e.g. 40.775507."),
      longitude: z.number().min(-180).max(-60).describe("The store's longitude: store.longitude of get_fivebelow_store, e.g. -73.91115."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_fivebelow_stores",
    `Five Below's store directory on ${SITE} By state: its cities with a store [{name, slug, url}]. By state + city, or a directory state or city link: that city's stores [{store_id, name, location_name, address_line1, address_line2, city, state, postal_code, country, phone, timezone, hours [{day, open, close, closed}], url}]. Returns ${ECHO}, state, city, count, cities, stores, notes. Phones are the stores' public business numbers. Send a store's url to get_fivebelow_store for its coordinates and holiday hours. Stores near a ZIP code are not offered. An unknown state or city is a charged 404. ${ONE}`,
    {
      state: z.string().length(2).optional().describe("A 2-letter US state, e.g. TX: its cities with a store. With city: that city's stores."),
      city: z.string().min(2).max(60).optional().describe("With state: one city's stores, as the directory lists it, e.g. Dallas."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a store directory state or city page, e.g. https://locations.fivebelow.com/tx/dallas. Send state or url, not both."),
    },
    post("stores"),
  );

  server.tool(
    "get_fivebelow_store",
    `One Five Below store by its page link (stores[].url) or by state, city and store_id on ${SITE} Returns ${ECHO}, store {store_id, name, location_name, store_name, address_line1, address_line2, city, state, postal_code, country, phone, latitude, longitude, timezone, hours [{day, open, close, closed}], holiday_hours [{date, open, close, closed}], hours_note, services, pickup_in_store, same_day_delivery, helium_balloons, open_date, coming_soon, closed, url}, notes. Hours, services and flags are the site's own. Use store_id, latitude and longitude with get_fivebelow_store_stock. An unknown store is a charged 404. ${ONE}`,
    {
      url: z.string().min(20).max(300).optional()
        .describe("A store page: stores[].url of get_fivebelow_stores, e.g. https://locations.fivebelow.com/ny/astoria/22-23-31st-street. Send url, or state, city and store_id together."),
      state: z.string().length(2).optional().describe("Or a 2-letter US state, with city and store_id, e.g. NY."),
      city: z.string().min(2).max(60).optional().describe("With state and store_id: the store's city, e.g. Astoria."),
      store_id: storeId.optional().describe("With state and city: a store number, stores[].store_id, e.g. 8116."),
    },
    post("store"),
  );

  server.tool(
    "get_fivebelow_suggestions",
    `Five Below's search-box suggestions on ${SITE} Returns ${ECHO}, query, count, suggestions [{position, text}] (up to 5 for the text typed), trending [{position, text}] (up to 5 trending searches the box shows when empty), notes. Send a suggestion to search_fivebelow. ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(60).describe("What has been typed so far, e.g. slime."),
    },
    post("suggestions"),
  );
}
