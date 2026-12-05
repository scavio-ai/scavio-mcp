import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ssense.ts: SSENSE (ssense.com, luxury and designer fashion; 36 storefront countries /
// 41 storefront locales, prices in the market's own currency). 1 credit on every tool. Rules the backend enforces and zod
// here does not: country must be one of the 36 storefront countries; language must be one the country offers; color and
// size are checked against the listing's own filter (unknown: 400, not charged); product takes id or url. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Prices, sale prices, price_source and final_sale
// are returned as shown by SSENSE; Scavio computes no discount.

const COUNTRIES = "us, ca, gb, au, fr, de, it, es, nl, at, ch, dk, se, no, ie, jp, kr, cn, hk, tw, sg, my, th, ph, vn, in, nz, ae, sa, bh, om, il, mx, ar, co, pr";
const SORTS = ["relevance", "price_asc", "price_desc", "discount_desc", "discount_asc", "popularity", "newest"] as const;

const BILL = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.";
const STORE = "SSENSE (ssense.com, luxury and designer fashion) for one of its 36 storefront countries (country, default us; language where a country has two). Scavio fetches the public SSENSE page on request; SSENSE publishes no public API.";
const MARKET = "country, language, locale, currency (as SSENSE shows it for the country)";
const PRICE = "price, regular_price, sale_price, price_source (full_price or markdown), final_sale, currency (as shown by SSENSE for the country; null where the page does not show them; Scavio computes no discount)";
const ROW = `position, id (the input of get_ssense_product), name, brand {id, name, slug}, style_code, url, image, ${PRICE}, in_stock, category_ids, gender`;
const LIST = `sort, filters {color, size}, page, page_size (120), total (null when SSENSE shows only the number of pages), total_pages, count, has_more, items [{${ROW}}], facets {sizes [{key, count}], colors [{key, count}], sale_count} (the listing's own size and colour filters: the inputs of size and color), notes`;
const FILTERS = "sort (relevance, price_asc, price_desc, discount_desc, discount_asc, popularity = Trending, newest = Latest arrivals), color and size (checked against the listing's own filter)";

const country = () =>
  z.string().min(2).max(2).optional()
    .describe(`The SSENSE storefront country (default us): ${COUNTRIES}. It sets the currency and the prices SSENSE shows.`);
const language = () =>
  z.enum(["en", "fr", "ja", "ko", "zh"]).optional()
    .describe("Storefront language where a country has two: ca and ch en | fr, jp en | ja, kr en | ko, cn en | zh (default en; France is fr only). Text comes back in that language, as the market shows it.");
const gender = () =>
  z.enum(["men", "women", "everything-else"])
    .describe("SSENSE department: men, women or everything-else (SSENSE's Everything Else department).");
const sort = () =>
  z.enum(SORTS).optional()
    .describe("relevance, price_asc, price_desc, discount_desc, discount_asc, popularity (SSENSE's Trending) or newest (Latest arrivals). Omit for SSENSE's default order.");
const page = () =>
  z.number().int().min(1).max(500).optional()
    .describe("Page (1-500), 120 products per page.");
const color = () =>
  z.string().min(1).max(40).optional()
    .describe("A colour as the storefront lists it (facets.colors[].key, e.g. black; French storefronts: noir; English names are also taken on the French and Japanese storefronts). A colour SSENSE does not list for the listing is refused (400, not charged).");
const size = () =>
  z.string().min(1).max(60).optional()
    .describe("A size as the listing's size filter shows it (facets.sizes[].key, e.g. 43, M, UNI). A size SSENSE does not list for the listing is refused (400, not charged).");
const designerSlug = (description: string) => z.string().min(1).max(80).describe(description);
const categorySlug = (description: string) => z.string().min(1).max(80).describe(description);
const query = (description: string) => z.string().min(1).max(200).describe(description);

const market = () => ({ country: country(), language: language() });
const listFilters = () => ({ sort: sort(), page: page(), color: color(), size: size() });

export function registerSsenseTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ssense/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_ssense",
    `Search ${STORE} Keywords within a department (men, women, everything-else), optionally within one designer, one category or the sale, with ${FILTERS}. Returns ${MARKET}, gender, query, designer, category, sale, ${LIST}. No match is an empty list. ${BILL}`,
    {
      query: query("Keywords, as typed in the SSENSE search box. Example: hoodie."),
      gender: gender(),
      designer: designerSlug("Restrict to one designer (get_ssense_designers designers[].slug, e.g. rick-owens).").optional(),
      category: categorySlug("Restrict to one category (get_ssense_categories categories[].slug for the same country and language, e.g. sneakers).").optional(),
      sale: z.boolean().optional().describe("true: search the sale only."),
      ...listFilters(),
      ...market(),
    },
    post("search"),
  );

  server.tool(
    "get_ssense_product",
    `One SSENSE product by id or ssense.com link, for the chosen country: ${MARKET}, requested_id, id, name, brand {id, name, slug}, gender, style_code, url, ${PRICE}, discount_percent (as shown by SSENSE, else null), in_stock, stock_detail (units: exact units per size in variants[].stock_units; in_stock_low_stock: in stock per size plus the low-stock number SSENSE shows in variants[].low_stock), color, composition, description (plain text, up to 1,000 characters), country_of_origin, category {id, name, slug}, category_ids, images, created_at, model_size_worn, variants [{sku, gtin, size, size_system, in_stock, stock_units, low_stock, measurements [{name, cm, inch}] (garment measurements)}], notes. SSENSE shows no reviews. An unknown id is a charged 404. ${BILL}`,
    {
      id: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("An SSENSE product id (items[].id of the listing tools). Example: 19660831."),
      url: z.string().min(1).max(500).optional()
        .describe("An ssense.com product link, instead of id. Its storefront (e.g. fr-ca) is used when country is not sent."),
      ...market(),
    },
    post("product"),
  );

  server.tool(
    "get_ssense_designer",
    `One designer's products at ${STORE} By designer slug and department, optionally on sale only, within a category, or with keywords; ${FILTERS}. Returns ${MARKET}, gender, designer, category, sale, query, ${LIST}. An unknown designer is a charged 404. ${BILL}`,
    {
      designer: designerSlug("A designer slug (get_ssense_designers designers[].slug, e.g. acne-studios) or an ssense.com designer link."),
      gender: gender(),
      sale: z.boolean().optional().describe("true: the designer's sale products only."),
      category: categorySlug("Restrict to one category (get_ssense_categories categories[].slug).").optional(),
      query: query("Keywords within the designer's products.").optional(),
      ...listFilters(),
      ...market(),
    },
    post("designer"),
  );

  server.tool(
    "get_ssense_category",
    `One category's products at ${STORE} By category slug (any level of the tree) and department, optionally with keywords; ${FILTERS}. Returns ${MARKET}, gender, category, query, ${LIST}. An unknown category is a charged 404. ${BILL}`,
    {
      category: categorySlug("A category slug for the same country and language (get_ssense_categories categories[].slug at any level, e.g. sneakers, bags, hoodies-zipups; French storefronts: French slugs such as sacs)."),
      gender: gender(),
      query: query("Keywords within the category.").optional(),
      ...listFilters(),
      ...market(),
    },
    post("category"),
  );

  server.tool(
    "get_ssense_sale",
    `The sale of one department at ${STORE} Optionally within one category or with keywords; ${FILTERS}. Sale prices, price_source and final_sale as shown by SSENSE. Returns ${MARKET}, gender, category, query, ${LIST}. ${BILL}`,
    {
      gender: gender(),
      category: categorySlug("Restrict the sale to one category (get_ssense_categories categories[].slug).").optional(),
      query: query("Keywords within the sale.").optional(),
      ...listFilters(),
      ...market(),
    },
    post("sale"),
  );

  server.tool(
    "get_ssense_designers",
    `Every designer in SSENSE's designer filter for one department and country: ${MARKET}, gender, count, designers [{id, name, slug (the input of get_ssense_designer and search_ssense designer), product_count (null when the page shows no counts)}] sorted by name, notes. ${BILL}`,
    {
      gender: gender(),
      ...market(),
    },
    post("designers"),
  );

  server.tool(
    "get_ssense_categories",
    `SSENSE's category tree for one department and country, with the product count SSENSE shows for each: ${MARKET}, gender, count, categories [{id, name, slug (the input of get_ssense_category and the category filters), level, product_count, children [...]}], notes. Names and slugs are the storefront's own (French on French storefronts). ${BILL}`,
    {
      gender: gender(),
      ...market(),
    },
    post("categories"),
  );
}
