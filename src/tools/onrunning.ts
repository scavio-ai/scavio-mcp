import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/onrunning.ts: On (www.on.com, the On running brand's own store). 1 credit per call on
// every tool and market. Product is offered in 7 markets (us, de, jp, gb, ca in French, kr, au); search, category and
// stores are US only. Rules the backend enforces and zod here does not: product needs exactly one of path or url;
// category takes path or url, not both; a link must be on an offered store and match country; language must be the
// market's own; filters take at most 6 facet ids, ONE value each (facets[].id -> facets[].options[].value as returned).
// Search and category can take 16 to 66 s (allow 180 s); product and stores answer in a few seconds. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["featured", "price_asc", "price_desc", "newest"] as const;

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "On (www.on.com, the On running brand's own store).";
const MARKETS =
  "us (default: www.on.com/en-us, USD), de (Germany, EUR, German), jp (Japan, JPY, Japanese), gb (United Kingdom, GBP), ca (Canada in French, CAD), kr (South Korea, KRW, Korean) or au (Australia, AUD)";
const PRICES =
  "Prices are as shown by On in the store's currency: price is the price it sells at today, was_price the site's own base price where it shows a discount, discount_percent the site's own percentage (null when it shows none); Scavio computes no saving. members_only, early_access and app_only are the site's own flags: a members-only item keeps only the price the site shows for members, and an early-access or app-only item returns no price.";
const ITEM =
  "product_id, style_id, name, color, short_description, gender, product_type, product_subtype, label, tags, members_only, url, product_path, image, currency, price, was_price, discount_percent, can_be_purchased, color_count, colors [{product_id, color, purchasable, product_path, url, image}]";
const SLOW = "Slow: measured 16 to 66 s, occasionally more; allow up to 180 s. Scavio retries a failed attempt once, then answers an unbilled 502.";
const US_ONLY = { country: z.enum(["us"]).optional().describe("us (default): the US store, the only one offered here.") };

export function registerOnrunningTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/onrunning/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_onrunning",
    `What the search box in the navigation of ${SITE} shows for the words typed: its top 6 products, the site's total count of matching styles and up to 8 suggested searches. On has no search results page, so there is no paging, sort or filter here: for a full listing use get_onrunning_category. US store only (USD). Returns store, country, language, currency, query, total, count, items [{${ITEM}}], suggestions, notes. Send an item's product_path to get_onrunning_product for every size with exact online units. ${PRICES} ${SLOW} ${ONE}`,
    {
      query: z.string().min(1).max(112).describe("Words typed into the site's search box, e.g. cloudsurfer. Required."),
      ...US_ONLY,
    },
    post("search"),
  );

  server.tool(
    "get_onrunning_category",
    `The items of one listing (/shop/<path>) on ${SITE} in the site's four sorts (featured, price_asc, price_desc, newest), with the site's own filter boxes (gender, product type, sizes, product model, activity, cushioning, conditions, color, technology, terrain and more), one value per filter. US store only (USD). Returns store, country, language, currency, path, url, sort, page, page_size, total, total_pages, has_more, count, filters, items [{${ITEM}}], facets [{id, name, options [{value, label}]}], sorts, notes. page_size is the site's own (55 or 24 items, by listing); the site loads further pages by adding them below the first, so a deeper page takes longer. total is the site's own count of matching styles (one item per style; colors lists its colors). facets carry value and label only: the page shows no counts. ${PRICES} A path or filter value the site does not offer is a charged 404. ${SLOW} ${ONE}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A listing's path as the site links it (/shop/<path>), e.g. shoes, apparel, accessories, trail-running, shoes/cloudmonster or mens/shoes. Omit (with no url) for the whole shop. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link, e.g. https://www.on.com/en-us/shop/trail-running?sortBy=price_asc (its sort and page are kept unless you send your own)."),
      sort: z.enum(SORTS).optional()
        .describe("featured (default: the site's own order), price_asc, price_desc or newest."),
      page: z.number().int().min(1).max(18).optional()
        .describe("Page, 1-18 (default 1)."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(200), z.number()])).optional()
        .describe('The site\'s own filters: an answer\'s facets[].id to ONE of its facets[].options[].value, exactly as returned, e.g. {"terrain": "all_terrain"}, {"colorCodes": "black"} or {"cushioning": "mid"}. One value per filter, at most 6 filters.'),
      ...US_ONLY,
    },
    post("category"),
  );

  server.tool(
    "get_onrunning_product",
    `One product color as its page gives it on ${SITE} with every size. Markets: ${MARKETS}; each answers in its own currency and language, while color names stay in English in every market. Returns store, country, language, currency, requested, product_id, style_id, name, color, gender, label, tags, url, product_path, price, was_price, discount_percent, status, backorderable, available_in_store, members_only, early_access, app_only, retail_only, coming_soon, last_season, subscription, product_type, product_subtype, age_group, activities, materials, country_of_origin, fit, facts [{title, value}], scales [{title, value, min, max}], technologies, breadcrumbs, images, color_count, colors [{product_id, color, gender, price, availability, product_path, url, image}], size_count, variants [{size, variant_sku, ean, price, discount_percent, online_units}], notes. online_units is On's own EXACT count of units available online for that size, as the page gives it, never derived or totalled by Scavio. colors[] gives every other color with its own price and the site's availability; send its product_path for that color's sizes. facts and scales are the style's own figures as the site lists them. Reviews and store stock are not available. ${PRICES} A product or color the site does not offer is a charged 404. Usually 3 to 9 s. ${ONE}`,
    {
      path: z.string().min(10).max(400).optional()
        .describe("A product's path as the site links it (items[].product_path of search or category, or colors[].product_path of a product), e.g. /products/cloudmonster-3-hyper-ls-u-3ug1001/unisex/white-cherrywood-shoes-3UG10016459. /products/<style>/<gender> alone answers the style's default color. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link, e.g. https://www.on.com/de-de/products/cloud-6-m-3mf1007/mens/navy-black-shoes-3MF10070516 (its locale picks the market)."),
      country: z.enum(["us", "de", "jp", "gb", "ca", "kr", "au"]).optional()
        .describe(`The store: ${MARKETS}.`),
      language: z.enum(["en", "de", "ja", "fr", "ko"]).optional()
        .describe("The store's own language (en for us, gb and au; de; ja; fr for ca; ko), sent only to confirm it; leave unset."),
    },
    post("product"),
  );

  server.tool(
    "get_onrunning_stores",
    `On's own stores worldwide as the stores page of ${SITE} lists them (On-owned stores only, not other retailers that sell On): region, city, name, store page url, address and opening hours as the page writes them, and its map link. region, city and query narrow the list. No phone numbers are listed on the page; product stock per store is not available. Returns store, url, total, count, regions, filters, stores [{region, city, name, url, address, hours, map_url}], notes. Usually 2 to 6 s. ${ONE}`,
    {
      region: z.string().min(1).max(60).optional()
        .describe("One of regions[] of an answer: Asia, Europe, North America, Oceania or South America."),
      city: z.string().min(1).max(80).optional()
        .describe("A city, matched in the page's city groups and addresses, e.g. New York."),
      query: z.string().min(1).max(100).optional()
        .describe("Words matched in store names, cities and addresses."),
      ...US_ONLY,
    },
    post("stores"),
  );
}
