import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/pokemoncenter.ts: Pokemon Center (pokemoncenter.com) in us, ca, gb, au, nz and de.
// 1 credit per call, except a US category, which is 2. Japan is a separate site and is not offered. Rules the backend
// enforces and zod here does not: category needs exactly one of slug or url; product needs id or url, naming the same
// product; a link's market must agree with country / language; language de only with country de; filters take one value
// each; min_price is not above max_price. A queue page is an uncharged 503. Usually 5 to 20 s, allow 120 s. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const CATEGORY_CREDITS =
  "2 credits on the us store, 1 on the others. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Pokémon Center (pokemoncenter.com), the official Pokémon store";
const MARKETS =
  "us (default, USD), ca (CAD), gb (GBP), au (AUD), nz (NZD) or de (EUR; German, or English with language en); each is that store's own products, prices and text. Japan is a separate site and is not offered";
const PRICES =
  "Prices are in the store's own currency as shown by Pokémon Center: price is what it asks now and list_price the higher list price shown next to it (null when none is shown); where sizes or versions differ in price, price is null and price_range gives the lowest and highest. Scavio computes no saving.";
const QUEUE = "When the store holds visitors in a queue, the answer is an uncharged 503: try again later.";
const TIME = "Usually 5 to 20 s; allow a client timeout of 120 s.";
const GRID_RETURNS =
  "filters, min_price, max_price, sort, page, page_size, total, in_stock_total, start, has_more, count, did_you_mean, items [{id, name, brand, url, price, list_price, price_range, available, release_date, made_on_demand, image}], facets [{id, name, options [{value, name, count, parent}]}], notes";
const LISTS =
  "total is the store's count and in_stock_total how many of them it shows as in stock now; available is false where the store marks an item out of stock. facets are the store's own filters for these results with its counts. did_you_mean is the store's own spelling hint, as it gives it. Past the last page items is empty and total null.";

const market = {
  country: z.enum(["us", "ca", "gb", "au", "nz", "de"]).optional().describe(`The store: ${MARKETS}.`),
  language: z.enum(["de", "en"]).optional()
    .describe("For country de only: de (default) or en. Every other store is in English."),
};
const grid = {
  sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "best_selling"]).optional()
    .describe("relevance, price_asc, price_desc, newest or best_selling. Omit for the store's own order."),
  page: z.number().int().min(1).max(100).optional().describe("Page, 1-100, 32 items a page (default 1)."),
  filters: z.record(z.string(), z.union([z.string().min(1).max(80), z.boolean(), z.number()])).optional()
    .describe('The store\'s own filters, one value each: category, character, type, region, gender or size to a facets[].options[].value of an answer, e.g. {"character": "Mr. Mime"} or {"category": "plush"}; in_stock, legendary, mythical, starter and fossil take true. Values are in the store\'s language. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(100000).optional().describe("Lowest price, in the store's currency."),
  max_price: z.number().min(0).max(100000).optional().describe("Highest price, in the store's currency."),
};

export function registerPokemoncenterTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/pokemoncenter/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_pokemoncenter",
    `What ${SITE} finds for the words typed: trading cards, plush, figures, clothing and more, 32 items a page with the store's total, its in-stock count, its own filters (category, Pokémon, type, region, gender, size, legendary, mythical, starter, fossil, in stock) and price band, and its five sorts. Markets: ${MARKETS}. Returns store, country, language, currency, query, ${GRID_RETURNS}. ${LISTS} ${PRICES} ${QUEUE} ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the store's search box, e.g. pikachu. Required."),
      ...grid,
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_pokemoncenter_category",
    `One category of ${SITE} by its slug or link, such as trading-card-game, plush, new-releases or back-in-stock: 32 items a page with the store's total, its in-stock count, its own filters, price band and five sorts. Markets: ${MARKETS}. Returns store, country, language, currency, slug, url, ${GRID_RETURNS}. ${LISTS} ${PRICES} A category the store does not have is a charged 404. ${QUEUE} ${TIME} ${CATEGORY_CREDITS}`,
    {
      slug: z.string().min(1).max(100).optional()
        .describe("A category as get_pokemoncenter_categories lists it (categories[].slug), e.g. plush, trading-card-game, new-releases or back-in-stock. Send slug or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link (categories[].url); its market, filters, sort and page are read from it and must not be sent again."),
      ...grid,
      ...market,
    },
    post("category"),
  );

  server.tool(
    "get_pokemoncenter_categories",
    `The main menu of ${SITE}, in the store's language: its sections, groups and every category link with the slug, and the filters and sort a link carries, to send to get_pokemoncenter_category. Links that are not categories (single products, collection pages) are listed with their url only. Markets: ${MARKETS}. Returns store, country, language, currency, count, categories [{name, url, slug, filters, sort, children}], notes. ${QUEUE} ${TIME} ${CREDITS}`,
    { ...market },
    post("categories"),
  );

  server.tool(
    "get_pokemoncenter_product",
    `One product of ${SITE} by its id or link: current price and availability as shown by Pokémon Center, list price, the store's own availability word (AVAILABLE, OUT_OF_STOCK or NOT_AVAILABLE; available is true only for AVAILABLE), the quantity limit per order as shown, release date and pre-order status, the store's own flags (new, back in stock, limited edition, limited quantity, final sale), made-on-demand items with the blanks they are printed on, and each size or color with its own price and availability. requires_invitation and requires_recaptcha are the site's own flags: the site marks this item as invitation-only or as protected checkout; Scavio only reports them. No unit counts and no reviews. Markets: ${MARKETS}. Returns store, country, language, currency, requested, id, sku, item_number, name, brand, url, price, list_price, price_range, availability, available, offer_type, made_on_demand, digital, preorder, released, release_date, new, back_in_stock, limited_edition, limited_quantity, final_sale, requires_invitation, requires_recaptcha, quantity_limit, quantity_limit_text, variants [{sku, size, color, price, list_price, availability, available}], blanks, categories, features, dimensions, weight, height, length, width, materials, care_instructions, country_of_origin, recommended_age, images, notes. ${PRICES} A product the store does not have is a charged 404. ${QUEUE} ${TIME} ${CREDITS}`,
    {
      id: z.string().min(3).max(30).optional()
        .describe("items[].id of search_pokemoncenter or get_pokemoncenter_category, the code in a product link, e.g. 72-10815-101. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on pokemoncenter.com (items[].url); its market is read from it."),
      ...market,
    },
    post("product"),
  );
}
