import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/harleydavidson.ts: Harley-Davidson's online store (harley-davidson.com). 1 credit per
// call on every tool and market. Markets on all three tools: us (USD), ca (CAD, en or fr) and de (EUR, German). Rules
// the backend enforces and zod here does not: category needs exactly one of category or url; product needs product_id
// or url; a link must be on an offered storefront and match country / language; language fr is Canada only; filters
// take at most 6 facet ids, up to 10 values each. Every tool usually takes 1 to 6 s; allow 120 s. No zod `.default()`:
// the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Harley-Davidson's online store (harley-davidson.com: parts, accessories, riding gear and clothing)";
const MARKETS = "us (default, USD), ca (CAD, language en or fr) or de (EUR, German); each is that storefront's own products, prices and text";
const PRICES =
  "Prices are as shown by Harley-Davidson in the storefront's currency: list_price is the higher price shown next to a sale price (null when none is shown), price_text and list_price_text the texts as written. Scavio computes no saving.";
const PRICE_FIELDS = "price, price_text, list_price, list_price_text";
const LIST_RETURNS = `url, sort, filters, page, page_size, total, has_more, count, items [{product_id, name, url, ${PRICE_FIELDS}, rating, review_count, badges, product_type, category, category_code, colors [{product_id, color}]}], facets [{id, name, options [{value, count, selected}]}], categories [{code, count}] (up to 60), notes`;
const LIST_NOTES =
  "A row shows one price and no stock: larger sizes can cost more, so call get_harleydavidson_product for each variant. Motorcycles are not in the lists; factory service parts are, with url null (get_harleydavidson_product reads them by product_id).";
const TIME = "Usually 1 to 6 s; allow a client timeout of 120 s.";

const market = {
  country: z.enum(["us", "ca", "de"]).optional()
    .describe(`The storefront: ${MARKETS}. Other Harley-Davidson storefronts are not offered.`),
  language: z.enum(["en", "fr", "de"]).optional()
    .describe("Only Canada has a choice: en (default) or fr. us is in en, de in de."),
};
const filterValue = z.union([z.string().min(1).max(400), z.number()]);
const list = {
  sort: z.enum(["relevance", "price_asc", "price_desc", "top_rated"]).optional()
    .describe("relevance (default), price_asc, price_desc or top_rated (average rating alone, whatever the number of reviews)."),
  page: z.number().int().min(1).max(200).optional().describe("Page, 1-200, 48 items a page (default 1)."),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value exactly as listed, or an array of them, e.g. {"priceRange": "$50 - $100"}, {"sizeArray": ["M", "L"]} or {"badges": "Sale"}. At most 6 filters. Ids and values differ by storefront; one the storefront does not use gives a charged empty list.'),
};

export function registerHarleydavidsonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/harleydavidson/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_harleydavidson",
    `The product results of ${SITE} for the words typed or a part number: 48 items a page with the site's total, its sorts, its own filters with counts (size, color, price range, features, collection, badges and more) and the category codes of the results. corrected_query is set when the site searched for a corrected spelling. Markets: ${MARKETS}. Returns store, country, language, currency, query, corrected_query, did_you_mean, ${LIST_RETURNS}. ${LIST_NOTES} ${PRICES} ${TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, or a part number, e.g. leather jacket. Required."),
      ...list,
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_harleydavidson_category",
    `One category of ${SITE}, e.g. mens-motorcycle-gloves or passenger-seats: 48 items a page with the site's total, its sorts and its own filters with counts. Markets: ${MARKETS}. Returns store, country, language, currency, category, ${LIST_RETURNS}. ${LIST_NOTES} ${PRICES} A category without products on the storefront is a charged 404. ${TIME} ${ONE}`,
    {
      category: z.string().min(2).max(101).optional()
        .describe("A category code: categories[].code of search_harleydavidson or breadcrumbs[].code of a product, e.g. mens-motorcycle-gloves, passenger-seats or parts. The codes are the same in every language. Send category or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on a US, Canadian or German storefront (its storefront picks the market)."),
      ...list,
      ...market,
    },
    post("category"),
  );

  server.tool(
    "get_harleydavidson_product",
    `One product as its page on ${SITE} gives it: every size, fit and color with its own price (larger sizes can cost more), online_units (the site's own available quantity online), backorder and preorder flags, the shipping and dealer pickup estimates as written, rating summary, materials and specs. A variant offered for dealer pickup only has no online_units (null or left out), and add_to_cart can be false while units are shown. Not included: dealers and dealer stock, review text, which motorcycles a part fits, images. Markets: ${MARKETS}. Returns store, country, language, currency, requested, product_id, name, url, ${PRICE_FIELDS}, rating, review_count, badges, product_type, promotion, out_of_stock, sold_in_store_only, inactive, not_available_message, vin_required, shipping_estimate, dealer_pickup_estimate, materials, specs [{name, values}], breadcrumbs [{name, code, url}], variants [{sku, product_id, size, waist, inseam, fit, color, finish, ${PRICE_FIELDS}, online_units, low_stock_remaining, max_per_order, add_to_cart, backorder, preorder, next_ship_text, delivery_methods, badges}], notes. ${PRICES} A product the storefront does not have is a charged 404. ${TIME} ${ONE}`,
    {
      product_id: z.union([z.string().min(4).max(40), z.number()]).optional()
        .describe("A product id: items[].product_id of search_harleydavidson or get_harleydavidson_category, or the id that ends a product link, e.g. 97682-25VM or 29400459. A variant's sku also works. Send product_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a US, Canadian or German storefront (its storefront picks the market)."),
      ...market,
    },
    post("product"),
  );
}
