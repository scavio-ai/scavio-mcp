import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/microsoftstore.ts: the Microsoft Store (microsoft.com) for hardware only (Surface, Xbox
// consoles, controllers, accessories), 13 storefronts by country (+ language en / fr in ca), each in its own language and
// currency. 1 credit on every tool. Rules the backend enforces and zod here does not: language must be one the country
// has (ca en or fr; every other country its one language); product takes id or url (a link's storefront must agree with
// country / language); filters keys are the facet ids, one value each. A product the site does not have, or an app, game
// or subscription (not hardware), is a charged 404. Usually 2 to 10 s, allow 60 s. No zod `.default()`: the MCP SDK would
// post a defaulted field on every call.

const SORTS = ["relevance", "newest", "price_asc", "price_desc"] as const;

const SITE = "the Microsoft Store (microsoft.com), hardware only";
const MARKETS =
  "Storefronts by country: us (default, USD), ca (CAD; English, or French with language fr), gb (GBP), ie, de, fr, it, es, nl (EUR), au (AUD), nz (NZD), jp (JPY), each in its own language and currency.";
const PRICES =
  "Prices are as shown by the Microsoft Store in the storefront's currency: price is what it asks now and original_price the price it shows struck through next to it (null when it shows only one); price_text and original_price_text are the site's own text, with its own tax wording where it shows one (e.g. incl. VAT); starting_from true means the site shows a starting price (From). badge is the site's own savings text; savings are never computed.";
const TIME = "Usually 2 to 10 s; allow 60 s.";
const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb, ie, de, fr, it, es, nl, au, nz or jp: the storefront, in its own language and currency.");
const language = z.string().min(2).max(10).optional()
  .describe("With country ca only: en (default) or fr. Every other storefront has one language; leave it out.");

export function registerMicrosoftStoreTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/microsoftstore/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_microsoftstore",
    `What ${SITE}, finds in its Hardware and Accessories department for the words typed: Surface, Xbox consoles, controllers, accessories, Certified Refurbished devices and replacement parts. About 90 items a page in the site's own order with its total, the price as shown, the struck-through original price, the savings badge, in-stock and pre-order flags, the site's filters with counts (category with sub-categories, price band, manufacturer, hard drive size, processor, features, accessory type, color) and its four sorts. A keyword is required. The site's pages can repeat a few items of the page before: keep the first of each id. ${MARKETS} Returns store, country, language, currency, query, sort, filters, unmatched_filters, page, total, count, has_more, items [{id, sku_id, name, url, image, price, original_price, price_text, original_price_text, starting_from, in_stock, pre_order, badge}], facets [{id, name, options [{value, name, count, children}]}], sorts, related_searches, notes. Send items[].id to get_microsoftstore_product. ${PRICES} ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the store's search box, e.g. xbox controller or surface laptop."),
      country,
      language,
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, the site's own order), newest, price_asc or price_desc."),
      filters: z.record(z.string(), z.string().min(1).max(200)).optional()
        .describe('The site\'s own filters, one value per facet: an answer\'s facets[].id to one facets[].options[].value (category children are sent the same way), e.g. {"category": "Microsoft Surface"} or {"price": "100To"}. Facet ids: category, price, manufacturer, harddrivesizeingb, processor, features, producttype, color. Values the site did not apply come back in unmatched_filters.'),
      page: z.number().int().min(1).max(30).optional()
        .describe("The page of results (default 1), about 90 items each."),
    },
    post("search"),
  );

  server.tool(
    "get_microsoftstore_product",
    `One hardware product of ${SITE}, by its id or link (a Surface, an Xbox console, a controller, an accessory): every version the site sells with its price, the struck-through original price, the savings badge and the site's availability. For Surface and Xbox consoles also the choices (processor, color, memory, storage) each version is made of, its stock flag, pre-order flag with release date and the site's stock code (inventory_sku); for controllers and accessories the buy box per version, with in_stock meaning the site offers it for sale now. Apps, games and subscriptions are not hardware and come back as a charged 404. No reviews exist on these pages. ${MARKETS} Returns store, country, language, currency, requested, id, name, page, category, url, brand, image, badge, options [{id, name, values [{value, name}]}], skus [{sku_id, name, options, price, original_price, price_text, original_price_text, starting_from, badge, in_stock, availability_text, pre_order, release_date, pre_order_text, inventory_sku, image}], sku_count, in_stock, price_range, notes. ${PRICES} A product the site does not have is a charged 404. ${TIME} ${CREDITS}`,
    {
      id: z.string().length(12).optional()
        .describe("The store's 12-character product id: items[].id of search_microsoftstore or products[].id of get_microsoftstore_suggestions, the last part of a product link, e.g. 8xn59crbsqgz. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.microsoft.com/en-us/d/xbox-wireless-controller/8xn59crbsqgz; its storefront is read from it."),
      country: country.describe("us (default), ca, gb, ie, de, fr, it, es, nl, au, nz or jp. With a url, the link's storefront is used and country must agree with it."),
      language,
    },
    post("product"),
  );

  server.tool(
    "get_microsoftstore_suggestions",
    `What the search box of the Microsoft Store (microsoft.com) suggests for the words typed so far: up to 5 products with their id, link and product type, and up to 5 search terms. product_type Devices is hardware (send its id to get_microsoftstore_product); other types are apps, games or subscriptions. Send a term to search_microsoftstore. ${MARKETS} Returns store, country, language, currency, query, count, products [{id, name, url, product_type, image}], terms, notes. ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).describe("The words typed so far, e.g. surface key."),
      country,
      language,
    },
    post("suggestions"),
  );
}
