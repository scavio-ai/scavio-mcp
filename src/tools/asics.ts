import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/asics.ts: ASICS' online stores in the UK and EU (asics.com). 2 credits per call on
// every tool and market. Markets on every tool: gb, de, fr, it, es, nl; the US storefront is not available (400, not
// charged). Rules the backend enforces and zod here does not: category takes a full category link (/c/<id>/); product
// takes product_id or url, not both; a link must be on an offered storefront and match country. Every tool usually takes
// 2 to 20 s; allow 120 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const TWO = "2 credits. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "ASICS' online store in the UK and EU (asics.com)";
const MARKETS =
  "gb (default, GBP, English), de (EUR, German), fr (EUR, French), it (EUR, Italian), es (EUR, Spanish) or nl (EUR, Dutch); each is that storefront's own products, prices and text";
const NO_US = "The US storefront is not available.";
const PRICES =
  "Prices are as shown by ASICS in the storefront's currency; list_price is the higher price the site shows next to it, null when it shows none.";
const NO_RATINGS = "Ratings and reviews are not available.";
const PRICE_FIELDS = "price, price_text, list_price, list_price_text";
const COLORS = "colors [{product_id, color, in_stock, url}]";
const LIST_RETURNS = `category_name, category_url, url, sort, page, page_size, total, total_pages, has_more, count, items [{product_id, style, name, type, url, ${PRICE_FIELDS}, members_only, in_stock, color, badges, image, ${COLORS}}], facets [{name, values [{value, count}]}], notes`;
const LIST_NOTES =
  "Each color is its own item. in_stock is the site's flag that the color can be ordered online. facets shows the site's filter values with counts; filtering by them is not available. Outlet products are not in the list. An item ASICS sells to members only is flagged and has no price.";
const TIME = "Usually 2 to 20 s; allow a client timeout of 120 s.";

const countries = z.enum(["gb", "de", "fr", "it", "es", "nl"]).optional();
const market = {
  country: countries.describe(`The storefront: ${MARKETS}. ${NO_US}`),
};
const list = {
  sort: z.enum(["most_popular", "newest", "price_asc", "price_desc"]).optional()
    .describe("most_popular (default, the site's own order), newest, price_asc or price_desc."),
  page: z.number().int().min(1).max(100).optional().describe("Page, 1-100, 24 items a page (default 1)."),
};

export function registerAsicsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/asics/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_asics",
    `Keyword search in ${SITE}: 24 items a page, one per color, with price, the style's other colors, the site's in-stock flag and its total, by popularity, newest or price. ${NO_US} Markets: ${MARKETS}. For some keywords ASICS shows a category instead: the items are then that category's and category_url names it. When it shows another page, such as a product, the list is empty and url is that page. Returns store, country, language, currency, query, ${LIST_RETURNS}. ${LIST_NOTES} ${NO_RATINGS} ${PRICES} ${TIME} ${TWO}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, in the storefront's language, e.g. gel-kayano. Required."),
      ...list,
      ...market,
    },
    post("search"),
  );

  server.tool(
    "get_asics_category",
    `One category of ${SITE} by its link: 24 items a page, one per color, with price, the style's other colors, the site's in-stock flag and its total, by popularity, newest or price. ${NO_US} Markets: ${MARKETS}. Returns store, country, language, currency, ${LIST_RETURNS}. ${LIST_NOTES} ${NO_RATINGS} ${PRICES} A link without a product list is a charged 404. ${TIME} ${TWO}`,
    {
      url: z.string().min(20).max(1500)
        .describe("A category link: categories[].url of get_asics_categories or get_asics_product, or category_url of search_asics. Links are per storefront, and the link picks the country. Required."),
      ...list,
      country: countries.describe("Not needed: the link's storefront picks the country. When sent, it must be the same."),
    },
    post("category"),
  );

  server.tool(
    "get_asics_categories",
    `The product categories in the menu of ${SITE}, named in the storefront's language, each with the link to send to get_asics_category as url. The outlet is left out, and a few entries have no products. ${NO_US} Markets: ${MARKETS}. Returns store, country, language, currency, count, categories [{name, parents, url}], notes. ${TIME} ${TWO}`,
    { ...market },
    post("categories"),
  );

  server.tool(
    "get_asics_product",
    `One product (one color of a style) of ${SITE} by id or link: price, every size with its EAN and in-stock flag, the style's other colors, specs, features and images. online_units is the site's online stock of this color over all its sizes, null when the page gives no clear figure; there is no unit count per size and no store stock, and the EU storefronts share one stock. Sizes are UK sizes on gb and EU sizes elsewhere. ${NO_US} Markets: ${MARKETS}. Returns store, country, language, currency, product_id, style, name, type, gender, url, ${PRICE_FIELDS}, in_stock, online_units, color, size_label, sizes [{size, width, ean, price, in_stock}], ${COLORS}, badges, pre_order, back_order, members_only, app_only, specs {surface, cushioning, support, heel_drop, weight}, features, categories [{name, url}], images, notes. ${NO_RATINGS} ${PRICES} A product ASICS sells to members or in its app only is flagged and has no price. A product the storefront does not have is a charged 404. ${TIME} ${TWO}`,
    {
      product_id: z.string().min(8).max(30).optional()
        .describe("Style and color: items[].product_id of search_asics or get_asics_category, e.g. 1011C167-001. Send product_id or url, not both."),
      url: z.string().min(20).max(1500).optional()
        .describe("Or a product link on an offered storefront (its storefront picks the country)."),
      ...market,
    },
    post("product"),
  );
}
