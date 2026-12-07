import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/crocs.ts: Crocs (crocs.com and its country storefronts). 1 credit per call on every
// tool and market. Search and product are offered in 12 countries (ca in English or French); category is US only.
// Rules the backend enforces and zod here does not: language fr needs country ca (every other storefront answers in
// its own language); category needs exactly one of path or url; product needs one of id or url; a link must be on an
// offered storefront and match country; color must match the color in id; price_min must not be above price_max.
// filters are {facets[].id: value or [values]} with ids lifestyle, size, color, jibbitable, jibbitz and values exactly
// as an answer returns them, at most 20 values each. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["recommended", "price_asc", "price_desc", "newest", "best_sellers", "top_rated"] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Crocs (crocs.com and its country storefronts).";
const ECHO = "store, country, language, currency";
const MARKETS =
  "us (default: crocs.com, USD), ca (crocs.ca, CAD; language en or fr), gb (crocs.co.uk, GBP), de (crocs.de, EUR), fr (crocs.fr, EUR), nl (crocs.nl, EUR), fi (crocs.fi, EUR), eu (crocs.eu, the pan-European storefront in English, EUR), jp (crocs.co.jp, JPY), kr (crocs.co.kr, KRW), au (crocs.com.au, AUD) or sg (crocs.com.sg, SGD)";
const LOCAL =
  "Each storefront answers in its own currency and language: facet and badge text are in the local language, while many product and color names on the European storefronts stay in English, as the site shows them.";
const PRICES =
  "Prices are as shown by Crocs in the storefront's currency (the site's own sale, regular and list price fields and its own discount percentage); Scavio computes no saving.";
const ITEM =
  "product_id, name, brand, url, image, currency, sale_price_low, sale_price_high, regular_price, regular_price_low, regular_price_high, discount_percent, rating_percent, rating_count, badges, promo_text, primary_category, color_count, colors [{color_id, name, url, image}], sizes";
const GRID = `sort, page, page_size (24), total, total_pages, has_more, count, filters [{id, values}], price_min, price_max, items [{${ITEM}}], facets [{id, name, options [{value, label, count}]}], facet_counts_exact, price_range {min, max}, sorts, notes. total and total_pages are the site's own figures; the site lists at most 42 pages of a listing (about 1,000 items) while total counts every match. facets are the site's own filters (style, size, color, holds Jibbitz charms, Jibbitz theme) with its own counts, which the site marks as approximate (facet_counts_exact false), so a filtered total can differ from an option's count; a sorted, filtered page can list fewer items than its own total (the site's behaviour). price_range is the price span of the matching items as the site states it (not a filter). discount_percent is the site's own percentage (null when it shows none). Send product_id to get_crocs_product for every color and size with exact online units`;
const FAST = "Usually answers in 2 to 8 s (Australia and Singapore up to about 12 s).";

const country = z.enum(["us", "ca", "gb", "de", "fr", "nl", "fi", "eu", "jp", "kr", "au", "sg"]).optional()
  .describe(`The storefront: ${MARKETS}.`);
const language = z.enum(["en", "fr"]).optional()
  .describe("Canada only: en (default) or fr. Every other storefront answers in its own language; leave unset there.");
const filterValue = z.union([z.string().min(1).max(200), z.number(), z.boolean()]);
const filterValues = z.union([filterValue, z.array(filterValue).min(1).max(20)]);

const gridFields = {
  sort: z.enum(SORTS).optional()
    .describe("recommended (default: the site's own order), price_asc, price_desc, newest, best_sellers or top_rated."),
  page: z.number().int().min(1).max(42).optional()
    .describe("Page, 1-42, 24 items a page (default 1). The site stops at 42 pages."),
  filters: z.record(z.string(), filterValues).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id (lifestyle, size, color, jibbitable, jibbitz) to one facets[].options[].value or an array of up to 20, exactly as returned, e.g. {"lifestyle": "Platforms and Wedges"}, {"color": ["black", "white"]} or {"size": "W8"}. Several values of one facet match any of them. Prices: price_min / price_max.'),
  price_min: z.number().min(0).optional().describe("Lowest price, in the storefront's currency."),
  price_max: z.number().min(0).optional().describe("Highest price, in the storefront's currency."),
};

export function registerCrocsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/crocs/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_crocs",
    `Keyword search on ${SITE} 24 items a page, the site's own order or one of its five sorts (price low to high and high to low, newest, best sellers, top rated), its own filters with counts and a price range. Markets: ${MARKETS}. ${LOCAL} Returns ${ECHO}, query, url, redirected_to and category (when the site answers a keyword with one of its category pages: that page's items in its own order, without the sort, page and filters sent), ${GRID}. ${PRICES} ${FAST} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Keywords, e.g. clog or hausschuhe (on crocs.de). Required."),
      ...gridFields,
      country,
      language,
    },
    post("search"),
  );

  server.tool(
    "get_crocs_category",
    `The items of one category (/c/<path>) on crocs.com, the US storefront (USD); category is US only. Same 24 a page, sorts, filters and price range as search_crocs. Returns ${ECHO}, path, url, title, category_id, breadcrumbs [{name, url}], ${GRID}. ${PRICES} A path that is not one of the site's categories is a charged 404. ${FAST} ${ONE}`,
    {
      path: z.string().min(1).max(300).optional()
        .describe("A category's path as the site links it (/c/<path>), e.g. women/footwear, footwear/clogs, sale, jibbitz or jibbitz-deal. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link, e.g. https://www.crocs.com/c/sale?sort=newest (its sort, page, filters and price range are kept unless you send your own)."),
      ...gridFields,
      country: z.enum(["us"]).optional().describe("us (default): crocs.com, the only storefront offered for category."),
    },
    post("category"),
  );

  server.tool(
    "get_crocs_product",
    `One product as its page gives it on ${SITE} every color and size. Markets: ${MARKETS}. ${LOCAL} Returns ${ECHO}, requested, product_id, name, brand, url, price, list_price, price_max, on_sale, rating, rating_count, badges, gender, silhouette, material_group, primary_category {id, url}, jibbitz_compatible, jibbitz_charm, simple_product, one_size, back_in_stock_alerts, min_order_quantity, orderable, color_count, size_count, variant_count, colors [{color_id, name, hex, orderable, size_count, image}], sizes [{size, name, orderable}], selected_color, selected_variant, images, variants [{variant_id, color_id, color_name, size, upc, price, list_price, online_units, orderable, back_in_stock_alerts, coming_soon, coming_soon_date, shown_in_search}], notes. Prices are as shown by Crocs in the storefront's currency: price is the price it sells at today, list_price the site's own list price beside it, price_max the top of the product's price span; per variant the same two fields; on_sale is true when price is below list_price; Scavio computes no saving. online_units is Crocs' own EXACT count of units available online for that color and size, as the page gives it, never derived or totalled by Scavio; on gb, de, fr, nl, fi and eu the site gives the same online_units figure for a variant on each of those storefronts. A simple product (one item, no colors or sizes, e.g. a Jibbitz charm) carries no unit count, only orderable. rating and rating_count are the site's own rating summary; review text is not available. sizes[].name is the size as the storefront labels it (e.g. 36-37 on crocs.de for M4W6). With color (or a color or size id), variants lists that color's sizes only. An unknown id, color or size is a charged 404. ${FAST} ${ONE}`,
    {
      id: z.string().min(3).max(40).optional()
        .describe("A product id (items[].product_id of search_crocs), e.g. 10001; a color of it, 10001-001; or one size, 10001-001-M4W6 (variants[].variant_id). Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.crocs.com/p/classic-clog/10001.html (its ?cid= color is kept)."),
      color: z.string().min(1).max(10).optional()
        .describe("One color (colors[].color_id), e.g. 001: variants lists that color's sizes only."),
      country,
      language,
    },
    post("product"),
  );
}
