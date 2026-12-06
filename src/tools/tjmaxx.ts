import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/tjmaxx.ts: T.J. Maxx (tjmaxx.tjx.com, the US off-price retailer's online store), US
// only, USD, online assortment only. 1 credit per tool. The backend's `brand` param accepts only tjmaxx (its default),
// so it is not exposed here. Rules the backend enforces and zod here does not: product and reveal need style_id or url
// (if both, the same item); category needs category or url (not both); store needs store_id or url; filters are
// refinement ids (digits) as an array, at most 8. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SORTS = ["relevance", "newest", "brand_asc", "brand_desc", "price_asc", "price_desc"] as const;
const STORE_FEATURES = ["delivery_service", "homegoods", "the_runway"] as const;
const MAX_PAGE = 200;
const PAGE_SIZE = 180;
const MAX_FILTERS = 8;
const STORES_MAX_PAGE = 100;
const STORES_MAX_PAGE_SIZE = 500;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "T.J. Maxx (tjmaxx.tjx.com, the US off-price retailer's online store), US only, prices in USD.";
const PRICES =
  "Prices are T.J. Maxx's online prices in USD as its site shows them. original_price is the struck-through original price T.J. Maxx shows on marked-down and clearance items; compare_at_price is the Compare At price as shown by T.J. Maxx (its own reference price). Both are returned as shown; Scavio derives nothing from them. Online assortment only: no store prices, store stock or store pickup.";
const ITEM =
  "position, style_id, color_id, url, brand, brand_hidden, title, price, price_text, original_price, original_price_text, compare_at_price, compare_at_price_text, low_stock_text, colors [{color_id, name}], image, is_collection";
const TILES =
  'brand_hidden is true where the grid hides the brand ("reveal designer"): reveal_tjmaxx_brand or get_tjmaxx_product returns it. low_stock_text is the grid\'s own low-stock line as shown. Collection tiles (is_collection, ids starting COL) group several items.';
const LIST = `retailer, site, country, currency, page, page_size, total, total_pages, has_more, count, sort, sort_shown (the order the site applied), filters_applied, items [{${ITEM}}], facets [{name, values [{label, filter, group, selected}]}] (category, size, color, price refinements; selected marks the ones applied; send filter back in filters)`;
const SLOW = "Answers usually take 3 to 30 s; a search without results can take up to 60 s. Allow a client timeout of 180 s.";

const styleId = z.union([z.string().min(8).max(14), z.number().int().positive()]).optional();
const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.number().int().min(1).max(PAGE_SIZE).optional()
    .describe(`Items per page, 1-${PAGE_SIZE} (default ${PAGE_SIZE}, the site's own).`),
  sort: z.enum(SORTS).optional()
    .describe("relevance (the site's featured order, default), newest, brand_asc, brand_desc, price_asc or price_desc: the site's sort menu. sort_shown says what the site applied."),
  filters: z.array(z.string().min(1).max(12)).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} refinement ids exactly as an earlier answer gives them in facets[].values[].filter (category, size, color, price), e.g. ["58827"]. One id per array item; never join several into one string. Several narrow together.`),
};

export function registerTjmaxxTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/tjmaxx/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_tjmaxx",
    `T.J. Maxx's own keyword search on ${SITE} Sorted (relevance, newest, brand, price), refined (category, size, color, price range) and paged (up to ${PAGE_SIZE} per page, pages up to ${MAX_PAGE}). Returns query, ${LIST}, notes. ${TILES} A search without results is an empty answer (charged), not an error. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(200).describe("Keywords, e.g. throw blanket. Required."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_tjmaxx_category",
    `One T.J. Maxx category listing by category path, N- id or link on ${SITE} Clearance, new arrivals and every menu category, sorted, refined and paged like search_tjmaxx. Returns category {category, ids, name, url}, breadcrumbs [{name, category, url}], ${LIST}, subcategories [{name, category, url}] (the page's own shop-by-category links), notes. ${TILES} ${PRICES} An unknown category is a charged 404. ${SLOW} ${ONE}`,
    {
      category: z.string().min(1).max(300).optional()
        .describe('A category as the site writes it: categories[].category of get_tjmaxx_categories, a listing\'s subcategories[].category or a product\'s breadcrumbs[].category (e.g. clearance/_/N-3951437597, new-arrivals/_/N-842114098), or its N- id alone (e.g. 3951437597). Send category or url.'),
      url: z.string().min(10).max(600).optional()
        .describe("Or a category link, e.g. https://tjmaxx.tjx.com/store/shop/clearance/_/N-3951437597."),
      ...listShape,
    },
    post("category"),
  );

  server.tool(
    "get_tjmaxx_categories",
    `T.J. Maxx's main menu on ${SITE} Returns retailer, site, count, categories [{name, category, url, groups [{name, items [{name, category, url}]}]}] (send a category to get_tjmaxx_category), notes. Takes no input. ${SLOW} ${ONE}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_tjmaxx_product",
    `One T.J. Maxx item by style id or link on ${SITE} Returns requested_style_id, style_id, is_collection, name, brand, title, url, color_id, default_color_id, price, price_text, price_type (regular or markedDown), clearance, original_price, original_price_text, compare_at_price, compare_at_price_text, compare_at_help_text (the site's own explanation of its Compare At price), savings_text_as_shown (the page's own savings line, verbatim, when shown), currency, online_units_total, mixed_color_prices, mixed_size_prices, shipping_surcharge (USD, 0 when none), shipping_surcharge_text, colors [{color_id, name}], sizes [{size_id, name}], skus [{sku_id, price, price_text, online_units, color, size}], details, style_number, collection_id, breadcrumbs [{name, category, url}], images, notes. online_units_total and skus[].online_units are the units T.J. Maxx shows as available online (its own stock figures). A collection id (COL...) answers the collection: style_id, brand, title, url, price, price_text, compare_at_price, compare_at_price_text, compare_at_help_text, colors, details, breadcrumbs, images and items (each item with the product fields above, sold separately; an item's brand is null where the collection page shows it only once). ${PRICES} An unknown item is a charged 404. ${SLOW} ${ONE}`,
    {
      style_id: styleId
        .describe("A style id: items[].style_id of search_tjmaxx or get_tjmaxx_category (digits, e.g. 1001204350), or a collection id starting COL. Send style_id or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or a product link (items[].url), e.g. https://tjmaxx.tjx.com/store/jump/product/18.5x26-Table-Lamp-With-Linen-Shade/1001204350."),
      color_id: z.string().min(4).max(20).optional()
        .describe("Optional: a color id (items[].color_id or colors[].color_id, e.g. NS16274493); the answer carries every color's SKUs either way."),
    },
    post("product"),
  );

  server.tool(
    "reveal_tjmaxx_brand",
    `The brand behind a T.J. Maxx grid tile whose brand is hidden (items[].brand_hidden, the site's "reveal designer" link) on ${SITE} Returns retailer, site, style_id, brand, notes. An unknown item is a charged 404. ${SLOW} ${ONE}`,
    {
      style_id: styleId
        .describe("The tile's style id (items[].style_id, digits, e.g. 1001243798). Send style_id or url."),
      url: z.string().min(10).max(600).optional().describe("Or the tile's product link (items[].url)."),
    },
    post("reveal-brand"),
  );

  server.tool(
    "get_tjmaxx_stores",
    `T.J. Maxx's store directory (every US store it lists, incl. Puerto Rico), filtered by state, city, ZIP start and store features. Returns retailer, site, filters {state, city, zip, features}, directory_total, total, page, page_size, has_more, count, stores [{store_id, name, address {street, city, state, zip}, phone (business line), hours, features, url}], notes. Stores are in the directory's own order: there is no distance search. Store stock, store prices and pickup are not offered. ${SLOW} ${ONE}`,
    {
      state: z.string().length(2).optional().describe("Two-letter state or territory code, e.g. PA or PR."),
      city: z.string().min(1).max(60).optional().describe("City name (exact match, case-insensitive), e.g. Abington."),
      zip: z.string().min(1).max(5).optional().describe("A ZIP code or its first digits, e.g. 191."),
      features: z.array(z.enum(STORE_FEATURES)).min(1).max(STORE_FEATURES.length).optional()
        .describe(`Store features every store must have, as the directory's own store-feature icons mark them: ${STORE_FEATURES.join(", ")}.`),
      page: z.number().int().min(1).max(STORES_MAX_PAGE).optional().describe(`Page, 1-${STORES_MAX_PAGE}.`),
      page_size: z.number().int().min(1).max(STORES_MAX_PAGE_SIZE).optional()
        .describe(`Stores per page, 1-${STORES_MAX_PAGE_SIZE} (default 100).`),
    },
    post("stores"),
  );

  server.tool(
    "get_tjmaxx_store",
    `One T.J. Maxx store by store id or store page link. Returns retailer, site, store_id, name, address {street, city, state, zip}, phone (business line), hours, features, latitude, longitude, url, nearby_stores (the page's own "stores near" list, same fields as get_tjmaxx_stores), notes. An unknown store is a charged 404. ${SLOW} ${ONE}`,
    {
      store_id: z.union([z.string().min(1).max(8), z.number().int().positive()]).optional()
        .describe("A store id (stores[].store_id of get_tjmaxx_stores, digits, e.g. 611). Send store_id or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or a store page link (stores[].url), e.g. https://tjmaxx.tjx.com/store/stores/Abington-PA-19001/611/aboutstore."),
    },
    post("store"),
  );
}
