import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/skatewarehouse.ts: Skate Warehouse (skatewarehouse.com, the US online skate shop),
// US only, USD, online only. 1 credit per tool. Rules the backend enforces and zod here does not: product and reviews
// need code or url (if both, the same product); category needs category or url (not both); filters are {facet, value}
// objects exactly as facets gives them, at most 8 (a Price value is a range such as "[40 TO 49.99]", a flag facet's
// value is "true"; values can contain commas and are never split). No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc", "name_asc", "name_desc"] as const;
const MAX_PAGE = 200;
const MAX_FILTERS = 8;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Skate Warehouse (skatewarehouse.com, the US online skate shop), US only, prices in USD.";
const PRICES =
  "Prices are Skate Warehouse's online prices in USD as its site shows them. msrp / msrp_text is the struck-through price as shown (the site's own footnote: MSRP or original selling price; actual sales may not have occurred at it). Scavio computes no discount. Online only: no store prices or store stock.";
const ITEM =
  "position, code, color_code, name, url, image, price, price_high, price_text, msrp, msrp_text, flags (badges as shown, e.g. Best Seller, Clearance -60%), deal_text, options_text, rating, review_count, vendor, product_category";
const LIST = `retailer, country, currency, page, page_size, total, total_pages, has_more, count, sort, filters_applied, items [{${ITEM}}], facets [{name, type, count, filter, values [{value, label, count, filter}]}] (flag facets carry one filter, value facets a filter per value; send a filter back in filters)`;
const SLOW = "Answers usually take 1 to 10 s, sometimes longer. Allow a client timeout of 180 s.";

const code = z.string().min(2).max(30).optional();
const listShape = {
  page: z.number().int().min(1).max(MAX_PAGE).optional().describe(`Page, 1-${MAX_PAGE}.`),
  page_size: z.union([z.literal(20), z.literal(50), z.literal(100)]).optional()
    .describe("Items per page: 20, 50 (default) or 100, the site's own page sizes."),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default), price_asc, price_desc, name_asc or name_desc: the sorts the site's filtered results offer."),
  filters: z.array(z.object({ facet: z.string().min(1).max(40), value: z.string().min(1).max(80) })).min(1).max(MAX_FILTERS).optional()
    .describe(`Up to ${MAX_FILTERS} filters, each an object exactly as an earlier answer gives it in facets[].filter or facets[].values[].filter, e.g. [{"facet": "Brand", "value": "Adidas"}, {"facet": "Price", "value": "[40 TO 49.99]"}, {"facet": "Clearance", "value": "true"}]. Facets: Brand, Size, Color, Price, New, Clearance, Bestseller and the product type's own. Keep each value whole (a value can contain a comma). Values of one facet widen the list together; different facets narrow it.`),
};

export function registerSkatewarehouseTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/skatewarehouse/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_skatewarehouse",
    `Keyword search on ${SITE} Sorted (relevance, price, name), filtered (brand, size, color, price range, new, clearance, best seller) and paged (20, 50 or 100 per page, pages up to ${MAX_PAGE}). Returns query, ${LIST}, notes. Every match of the words, with the site's filter panel: it can list more items than the site's quick search box, which sends some words straight to a category page. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. bones reds bearings. Required."),
      ...listShape,
    },
    post("search"),
  );

  server.tool(
    "get_skatewarehouse_category",
    `One Skate Warehouse category, brand or clearance listing by code (e.g. SALESHOE, BONESBR) or category page (e.g. decks.html) on ${SITE} Sorted, filtered and paged like search_skatewarehouse. Returns category {code, name, product_type, path, url}, ${LIST}, categories [{name, code, path, url}] (the category page's own sub-category and brand links, for category pages), notes. category.name is null for a category sent by code (names are in get_skatewarehouse_categories and get_skatewarehouse_brands). A few categories are listed as their page shows them, without facets or filters (said in notes). An unknown category code answers with no items. ${PRICES} ${SLOW} ${ONE}`,
    {
      category: z.string().min(2).max(300).optional()
        .describe('A category code (categories[].code of get_skatewarehouse_categories or brands[].code of get_skatewarehouse_brands, e.g. SALESHOE, BONESBR, INDEPENDENT) or a category page (categories[].path, e.g. decks.html, wheels.html). Send category or url.'),
      url: z.string().min(10).max(600).optional()
        .describe("Or a skatewarehouse.com category link (catpage-<CODE>.html or a category page such as decks.html)."),
      product_type: z.string().min(1).max(40).optional()
        .describe("Optional: the site's product type (category.product_type of an earlier answer, e.g. Shoes, Wheels, Decks); adds the filters the site offers within that type (e.g. Upper Material, Sole Type). Category pages such as decks.html give it."),
      ...listShape,
    },
    post("category"),
  );

  server.tool(
    "get_skatewarehouse_product",
    `One Skate Warehouse product by code or link on ${SITE} Returns requested_code, requested_color, code, name, style_name, full_name, brand, brand_category {name, code, path, url}, product_category, season, style_number, url, image, image_count, has_360_view, price, price_high, sale_flag_text, msrp, msrp_text, you_save_text (the site's own savings line, as shown), deal_text, free_shipping_text, notices, skus [{sku, name, price, in_stock_text, in_stock_units, gtin13, attributes [{name, value, code}]}], description_bullets, rating, review_count, rating_distribution [{stars, percent}], reviews [{rating, title, text, date, would_recommend}], notes. in_stock_text is the site's "In Stock" value exactly as shown: "Yes", a number, or "6+" (the site shows no more than that); in_stock_units is set only when the site shows a plain number. Items with one SKU show no stock line. No reviewer names or places. ${PRICES} An unknown product is a charged 404. ${SLOW} ${ONE}`,
    {
      code: code.describe("A product code (items[].code of search_skatewarehouse or get_skatewarehouse_category, e.g. INELSTR or BSREDBR; the code in a product link's descpage-<CODE>.html). Send code or url."),
      url: z.string().min(10).max(600).optional()
        .describe("Or a skatewarehouse.com product link (items[].url), e.g. https://www.skatewarehouse.com/Independent_Stage_11_Standard_Truck/descpage-INELSTR.html."),
      color: z.string().min(1).max(8).optional()
        .describe("Optional color code (items[].color_code, e.g. SI), as the site's product links carry it."),
    },
    post("product"),
  );

  server.tool(
    "get_skatewarehouse_reviews",
    `All reviews of one Skate Warehouse product in one answer (no paging) on ${SITE} Returns code, name, rating, review_count, rating_distribution [{stars, percent}], count, reviews [{rating, title, text, date, would_recommend}], notes. would_recommend is the site's own "Would Recommend" mark. No reviewer names or places. An unknown product is a charged 404. ${SLOW} ${ONE}`,
    {
      code: code.describe("A product code (items[].code, e.g. SFBNWH). Send code or url."),
      url: z.string().min(10).max(600).optional().describe("Or a skatewarehouse.com product link (items[].url)."),
    },
    post("reviews"),
  );

  server.tool(
    "get_skatewarehouse_brands",
    `Every brand on the brands page of ${SITE} Returns retailer, country, currency, count, brands [{name, code, path, url, popular}] (popular = in the page's Popular Brands block; send code to get_skatewarehouse_category for the brand's items), notes. Takes no input. ${SLOW} ${ONE}`,
    {},
    post("brands"),
  );

  server.tool(
    "get_skatewarehouse_categories",
    `The category menu of ${SITE} Returns retailer, country, currency, count, categories [{name, group, subgroup, code, path, url, on_sale}] (send code or path to get_skatewarehouse_category; on_sale marks the menu's clearance links as the site styles them), notes. Takes no input. ${SLOW} ${ONE}`,
    {},
    post("categories"),
  );
}
