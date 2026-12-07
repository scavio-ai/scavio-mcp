import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/stoneisland.ts: Stone Island's online store (stoneisland.com). 1 credit per call on
// every tool and market. Markets on search, category, categories and product: us, gb, de, jp, kr, au, ch, se, pl; store
// availability: us, gb, de, jp, kr; stores: worldwide. Rules the backend enforces and zod here does not: category needs
// exactly one of category or url; product and store availability need product_id or url; a link must be on an offered
// storefront and match country; store availability needs a color and a size (or a sku), and latitude with longitude;
// filters take only the seven facet ids, up to 10 values each. Every tool usually takes 1 to 6 s; allow 120 s. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Stone Island's online store (stoneisland.com)";
const MARKETS =
  "us (default, USD), gb (GBP), de (EUR, German), jp (JPY, Japanese), kr (KRW, Korean), au (AUD), ch (CHF), se (SEK) or pl (PLN), the last four in English; each is that storefront's own products, prices and text";
const PRICES =
  "Prices are as shown by Stone Island in the storefront's currency; price_max is the highest price of an item whose price differs by size (kids' items on the European storefronts), else null or left out. No earlier or struck-through price is included, and an early_access item has no price.";
const UNITS = "online_units is the site's own quantity for the size online at the time of the request, often 1 or 2.";
const PRICE_FIELDS = "price, price_text, price_max, price_max_text";
const LIST_RETURNS = `sort, filters, page, page_size, total, has_more, count, items [{product_id, name, model, url, ${PRICE_FIELDS}, color, fit, available, coming_soon, early_access, sizes [{size, online_units}], colors [{product_id, color}]}], facets [{id, name, options [{value, count, selected}]}] (color has no counts), notes`;
const LIST_NOTES = `Each color is its own item with its own product_id, and sold-out items stay in the list. ${UNITS}`;
const STORE_FIELDS =
  "store_id, name, type, address, city, state, postal_code, country, country_name, latitude, longitude, phone, hours [{days, hours}], services";
const TIME = "Usually 1 to 6 s; allow a client timeout of 120 s.";

const market = {
  country: z.enum(["us", "gb", "de", "jp", "kr", "au", "ch", "se", "pl"]).optional()
    .describe(`The storefront: ${MARKETS}. Other Stone Island storefronts are not offered.`),
};
const filterValue = z.union([z.string().min(1).max(400), z.number()]);
const list = {
  sort: z.enum(["relevance", "price_asc", "price_desc"]).optional()
    .describe("relevance (default, the site's own order), price_asc or price_desc."),
  page: z.number().int().min(1).max(100).optional().describe("Page, 1-100, 25 items a page (default 1)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: a facets[].id of an answer (color, category, style, size, collection, material, fit) to one of its facets[].options[].value as listed, or an array of them, e.g. {"style": "Coach Jackets", "size": ["L", "XL"]}. Values are in the storefront\'s language; one the storefront does not use gives a charged empty list.'),
};
const productUrl = z.string().min(20).max(1500).optional();

export function registerStoneislandTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/stoneisland/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_stoneisland",
    `The product results of ${SITE} for the words typed or an article number: 25 items a page, one per color, with the units online of each size, the site's total, its price sorts and its own filters (color, category, style, size, collection, material, fit). Markets: ${MARKETS}. Returns store, country, language, currency, query, ${LIST_RETURNS}. ${LIST_NOTES} ${PRICES} ${TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the site's search box, in the storefront's language, or an article number, e.g. jacket or 4100027. Required."),
      ...list,
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_stoneisland_category",
    `One category of ${SITE}, e.g. main-coats-jackets or a link from get_stoneisland_categories: 25 items a page, one per color, with the units online of each size, the site's total, its price sorts and its own filters. Markets: ${MARKETS}. Returns store, country, language, currency, category, category_name, url, breadcrumbs [{name, category, url}], ${LIST_RETURNS}. ${LIST_NOTES} ${PRICES} A category the storefront does not have is a charged 404. ${TIME} ${ONE}`,
    {
      category: z.string().min(2).max(80).optional()
        .describe("A category id: category of a get_stoneisland_category answer or breadcrumbs[].category of a product, e.g. main-coats-jackets, main-knitwear or main-shoes. The ids are the same in every language. Send category or url, not both."),
      url: z.string().min(20).max(1500).optional()
        .describe("Or a category link: categories[].url of get_stoneisland_categories (its storefront picks the country)."),
      ...list,
      ...market,
    },
    post("category"),
  );

  server.tool(
    "get_stoneisland_categories",
    `The product categories in the menu of ${SITE}, named in the storefront's language, each with the link to send to get_stoneisland_category as url. The menu does not list every subcategory: the style filter of a category narrows it further. Markets: ${MARKETS}. Returns store, country, language, currency, count, categories [{name, group, url}], notes. ${TIME} ${ONE}`,
    { ...market },
    post("categories"),
  );

  server.tool(
    "get_stoneisland_product",
    `One product of ${SITE} in one color: each size with its own price, sku and online_units, the model's other colors with their product_id, composition, care, country of manufacture, fit and the site's limited availability flag. A model id without a color returns the colors only. Not included: reviews, images, price history. Markets: ${MARKETS}. Returns store, country, language, currency, requested, product_id, model_id, name, model, url, ${PRICE_FIELDS}, color, available, limited_availability, coming_soon, early_access, online_exclusive, store_exclusive, description, style_notes, composition, care, made_in, fit, model_wears, breadcrumbs [{name, category, url}], sizes [{size, size_label, sku, price, online_units, available}] (size UN is one size), colors [{product_id, color, selected, available, online_exclusive, store_exclusive, url}], notes. ${UNITS} ${PRICES} A product the storefront does not sell is a charged 404. ${TIME} ${ONE}`,
    {
      product_id: z.string().min(17).max(40).optional()
        .describe("A product id (model and color): items[].product_id of search_stoneisland or get_stoneisland_category, or the id that ends a product link, e.g. L2S154100027S0F27V0029. A model id without the color lists the colors only. Send product_id or url."),
      url: productUrl.describe("Or a product link on an offered storefront (its storefront picks the country)."),
      ...market,
    },
    post("product"),
  );

  server.tool(
    "get_stoneisland_store_availability",
    `The Stone Island stores of one country that hold one size of a product, with the site's own units per store, as its store reservation check answers. Countries: us (default), gb, de, jp, kr. Only stores that take reservations on the site are covered (no outlets), so a store that is not listed shows none or takes no reservations. The units can differ from the shelf: call the store before a trip. Returns store, country, language, product_id, size, sku, latitude and longitude when sent, count, stores [{${STORE_FIELDS}, units, distance (only when a point is sent)}], notes. A size no store holds is an empty list; an unknown product or size is a charged 404. ${TIME} ${ONE}`,
    {
      product_id: z.string().min(17).max(40).optional()
        .describe("A product id with its color, e.g. L2S154100027S0F27V0029 (send size too), or a sizes[].sku of get_stoneisland_product, which already holds the size. Send product_id or url."),
      url: productUrl.describe("Or a product link on the us, gb, de, jp or kr storefront, with size."),
      size: z.union([z.string().min(1).max(10), z.number()]).optional()
        .describe("sizes[].size of get_stoneisland_product, e.g. L, 3X (3XL also works), 32 or UN (one size). Required unless product_id is a sku."),
      country: z.enum(["us", "gb", "de", "jp", "kr"]).optional()
        .describe("The country whose stores are checked: us (default), gb, de, jp or kr."),
      latitude: z.number().min(-90).max(90).optional()
        .describe("With longitude: adds each store's straight-line distance from this point, e.g. 40.7484. The whole country is listed whatever the distance."),
      longitude: z.number().min(-180).max(180).optional().describe("With latitude, e.g. -73.9857."),
    },
    post("store-availability"),
  );

  server.tool(
    "get_stoneisland_stores",
    `The stores in Stone Island's own store locator worldwide (own stores, shops in department stores, outlets), by country or city, with address, phone, hours and services as published, in English. Other retailers that sell Stone Island are not included. Returns store, country, city, total, count, stores [{${STORE_FIELDS}}], countries [{country, count}], notes. ${TIME} ${ONE}`,
    {
      country: z.string().min(2).max(10).optional()
        .describe("A two-letter country code, e.g. us, it, jp or kr. Default: all countries."),
      city: z.string().min(1).max(60).optional()
        .describe("Part of the city or store name, in English, e.g. New York or Munich."),
    },
    post("stores"),
  );
}
