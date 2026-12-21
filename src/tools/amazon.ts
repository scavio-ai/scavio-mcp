import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse, type TrimOptions } from "../lib/trim-response.js";

// Amazon changed and now returns a normalized shape
// instead of the old raw passthrough. Two consequences for these tool schemas:
//
// 1. Eleven params were removed because the current source site has no equivalent:
//    sort_by, pages, category_id, merchant_id, language, currency, device,
//    zip_code, autoselect_variant, and the domain/start_page aliases. sort_by is
//    the one worth calling out - the marketplace accepts every sort value and
//    returns the identical unordered result set, so it was a filter that did
//    nothing. Leaving it in a tool schema would be worse than removing it: a
//    model reads the schema as a promise and would plan "get the cheapest" as a
//    single call. The API still accepts `domain` and `start_page` as deprecated
//    aliases; they are absent here because there is no reason to offer a model
//    two spellings of one param.
//
// 2. Locale is now a single `country` param carrying a TWO-LETTER country code
//    (us, gb, de), not an Amazon domain suffix (com, co.uk) and not a ZIP.
//
// The nine data tools cost 1 credit each. get_amazon_options is a free lookup:
// it is the only Amazon path that is a GET, takes no params, needs no auth and
// is not billed.

// Kept in one place so search, product and offers cannot drift. `gb` is spelled
// out because `uk` is the mistake a model makes here, and an unknown code
// silently falls back to `us` rather than erroring, which would be invisible.
const COUNTRY_DESCRIPTION =
  "Country, e.g. 'us'. UK is 'gb'. Unknown codes silently fall back to us.";

const countryField = z
  .string()
  .regex(/^[A-Za-z]{2}$/)
  .optional()
  .describe(COUNTRY_DESCRIPTION);

const minPrice = z.number().min(0).optional()
  .describe("Keep rows priced >= this (marketplace currency). Filters the fetched page: same credit, fewer rows.");
const maxPrice = z.number().min(0).optional()
  .describe("Keep rows priced <= this (marketplace currency). Filters the fetched page.");
const asinField = z
  .string()
  .length(10)
  .describe("ASIN, e.g. 'B09V3KXJPB'.");

export function registerAmazonTools(server: McpServer, getClient: () => ScavioClient) {
  const call = (path: string, opts?: TrimOptions) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(path, params);
      return trimResponse(data, opts);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_amazon",
    `Search Amazon products. No sort option (always relevance). No category filter; min_price/max_price filter the returned page. 1 credit/page.`,
    {
      query: z.string().min(1).max(500)
        .describe("Product query."),
      country: countryField,
      page: z.number().int().min(1).optional()
        .describe("Page, 1-based."),
      min_price: minPrice,
      max_price: maxPrice,
    },
    // data.filters is ~60% of a search page: refinement links for filters
    // this tool cannot apply (no category params). Dropped from MCP output.
    call("/api/v1/amazon/search", { dropKeys: ["filters"] }),
  );

  server.tool(
    "get_amazon_product",
    `Full Amazon product page for an ASIN. Price is buy-box price; use get_amazon_offers for competing sellers. 1 credit.`,
    {
      asin: asinField,
      country: countryField,
    },
    call("/api/v1/amazon/product"),
  );

  server.tool(
    "get_amazon_offers",
    `All sellers for an Amazon ASIN with prices and conditions. First page only, no pagination. Optional seller and price filters on that list. 1 credit.`,
    {
      asin: asinField,
      country: countryField,
      seller: z.string().min(1).max(100).optional()
        .describe("'amazon' = sold by Amazon itself (not Amazon Resale); else an exact seller name or seller_id."),
      min_price: minPrice,
      max_price: maxPrice,
    },
    call("/api/v1/amazon/offers"),
  );

  // Pages outside the plugin. Each takes `country` only, and a market the page
  // does not answer in is a 400 (not a silent fallback), so the lists below
  // are what a live call proved.
  const pageCountry = (supported: string) =>
    z.string().regex(/^[A-Za-z]{2}$/).optional().describe(`Country, default 'us'. UK is 'gb'. ${supported}`);
  const sellerId = z.string().min(8).max(20)
    .describe("Amazon seller id, e.g. 'A17MC6HOH9AVE6' (seller_id on an offer, or seller= in a seller page URL).");
  const category = z.string().max(60).optional()
    .describe("Department slug ('electronics') or node id ('502394') from subcategories[].category. Omit for the top level.");

  server.tool(
    "get_amazon_bestsellers",
    `Amazon Best Sellers or New Releases top 100 for a category, 50 ranks a page (page 1-2). Ranks 31-50 of a page have asin+rank only. Also returns subcategories to drill into. 1 credit.`,
    {
      category,
      list: z.enum(["bestsellers", "new_releases"]).optional().describe("Default bestsellers."),
      page: z.number().int().min(1).max(2).optional().describe("1 = ranks 1-50, 2 = 51-100."),
      country: pageCountry("Not cn."),
    },
    call("/api/v1/amazon/bestsellers"),
  );

  server.tool(
    "get_amazon_categories",
    `One level of Amazon's category tree: departments, or a category's children, with node ids for get_amazon_category and get_amazon_bestsellers. 1 credit.`,
    {
      category,
      country: pageCountry("Not cn. Node ids differ per country."),
    },
    call("/api/v1/amazon/categories"),
  );

  server.tool(
    "get_amazon_category",
    `Products in an Amazon category (browse node), paged: asin, price, was_price, rating, reviews, badge. 1 credit/page.`,
    {
      node_id: z.string().regex(/^\d{1,15}$/).describe("Browse node id, e.g. '502394' (from get_amazon_categories)."),
      page: z.number().int().min(1).max(400).optional().describe("Page, 1-based."),
      country: pageCountry("Not cn."),
    },
    call("/api/v1/amazon/category"),
  );

  server.tool(
    "get_amazon_seller",
    `Amazon marketplace seller profile: ratings for 30d/90d/12m/lifetime, star breakdown, business name/address, latest 5 feedback. amazon.com only. 1 credit.`,
    {
      seller_id: sellerId,
      country: pageCountry("Only 'us'."),
    },
    call("/api/v1/amazon/seller"),
  );

  server.tool(
    "get_amazon_seller_products",
    `What an Amazon marketplace seller lists (their storefront), paged. 1 credit/page.`,
    {
      seller_id: sellerId,
      page: z.number().int().min(1).max(400).optional().describe("Page, 1-based."),
      country: pageCountry("Not cn."),
    },
    call("/api/v1/amazon/seller-products"),
  );

  server.tool(
    "get_amazon_search_suggestions",
    `Autocomplete terms Amazon's search box shows for a partial query (about 10), in Amazon's order. 1 credit.`,
    {
      query: z.string().min(1).max(100).describe("Partial term, e.g. 'air fry'."),
      country: pageCountry("Not cn or in."),
    },
    call("/api/v1/amazon/suggestions"),
  );

  server.tool(
    "get_amazon_options",
    `List supported Amazon marketplaces and country codes. Free, no args.`,
    {},
    async () => {
      try {
        const data = await getClient().get("/api/v1/amazon/options");
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );
}
