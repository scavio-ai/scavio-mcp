import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/titleist.ts: Titleist (titleist.com and the brand's own stores in Canada, the UK,
// Germany, Japan and Korea). 1 credit per call on every tool and market. Search, category, product, variant and
// suggestions are offered in us (USD), ca (CAD), gb (GBP), de (EUR, German), jp (JPY, Japanese) and kr (KRW, Korean);
// fitters in us, ca and gb only. Rules the backend enforces and zod here does not: the sort must be one the store
// offers (featured, best_sellers, newest, price_desc, price_asc on every store's category pages except jp, which has
// no newest; on search, sort is offered in ca, gb and de only); category needs exactly one of path or url; product
// needs pid or url; variant needs variant_id alone or master_id with options; fitters needs location or zip, not both;
// a link must be on a Titleist store and match country; filters take at most 6 facet ids, up to 10 values each;
// min_price and max_price go together. Search and category usually take 1 to 10 s, product 1 to 12 s, variant,
// suggestions and fitters 1 to 6 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Titleist (titleist.com and the brand's own stores in Canada, the UK, Germany, Japan and Korea)";
const MARKETS =
  "us (default: titleist.com, USD), ca (CAD), gb (GBP), de (EUR, German), jp (JPY, Japanese) or kr (KRW, Korean); each is the store's own catalog, prices and product ids";
const PRICES =
  "Prices are as shown by Titleist in the store's currency: price is the figure, price_text the same price as the site writes it and price_unit the unit it writes after it (e.g. /dozen, /Iron); list_price is a struck price where the site shows one (null when none is shown). Promotion callouts and badges are as written; Scavio computes no saving. Items Titleist sells to signed-in Team Titleist members only are flagged members_only and carry no price figure, only the price text the site shows.";
const ITEM =
  "pid, name, url, category, price, price_text, price_unit, list_price, list_price_text, badges, members_only, members_type, colors_available, swatches [{variant_id, name, color, members_only}]";
const GRID_RETURNS = `sort, site_sort, page, page_size, total, has_more, count, filters, min_price, max_price, items [{${ITEM}}], facets [{id, name, options [{value, name, count, selected, min_price, max_price}]}], sorts [{id, label}], notes`;
const OPTIONS =
  "options [{attribute, label, selected_value, selected_name, values [{value, name, selected, selectable, note, members_only}]}]";
const PRODUCT_FIELDS = `pid, master_id, sku, name, currency, price, price_text, price_unit, list_price, list_price_text, availability, availability_text, ship_estimate, badges, promotions [{text, details}], members_only, members_type, subscription_available, ${OPTIONS}, play_numbers [{value, available, note}], custom_options [{id, label, values [{value, name, selected, brand, upcharge, upcharge_text}]}]`;
const NO_MORE = "Titleist shows no unit counts; no reviews, store stock or images are returned.";
const GRID_TIME = "Usually 1 to 10 s.";
const PAGE_TIME = "Usually 1 to 12 s.";
const CALL_TIME = "Usually 1 to 6 s.";

const country = z.enum(["us", "ca", "gb", "de", "jp", "kr"]).optional().describe(`The store: ${MARKETS}. Other Titleist stores are not offered.`);
const filterValue = z.union([z.string().min(1).max(120), z.number()]);
const gridBase = (pageSize: number) => ({
  page: z.number().int().min(1).max(50).optional()
    .describe(`Page, 1-50, ${pageSize} items a page, the site's own page size (default 1).`),
  filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).min(1).max(10)])).optional()
    .describe('The site\'s own filters: an answer\'s facets[].id to one of its facets[].options[].value as returned (plain text), or an array of them, e.g. {"golfBallFeel": "Very Soft"} or {"color": ["White", "Yellow"]}. At most 6 filters. The price band goes in min_price / max_price.'),
  min_price: z.number().min(0).max(100000000).optional()
    .describe("Lowest price of a price band in the store's currency (the price facet's options carry min_price / max_price); send with max_price."),
  max_price: z.number().min(0).max(100000000).optional()
    .describe("Highest price of a price band in the store's currency; send with min_price."),
});
const SORTS = ["featured", "best_sellers", "newest", "price_desc", "price_asc"] as const;

export function registerTitleistTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/titleist/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_titleist",
    `The product results of the search box of ${SITE} for the words typed: 12 items a page with the site's product count, its own filters with counts (ball feel, flight and spin, family, color, category, price band and more), the categories it links and, where the store offers them, its sorts. A search the site sends to one of its own pages without products (e.g. a brand page) is an empty list with that page in redirect_url. Markets: ${MARKETS}. Returns store, country, language, currency, query, ${GRID_RETURNS}, redirect_url, categories [{name, url}]. A tile shows one price per product; send its pid to get_titleist_product or a swatches[].variant_id to get_titleist_variant for each variant's own price and availability. ${PRICES} ${GRID_TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the site's search box, e.g. pro v1. Required."),
      sort: z.enum(SORTS).optional()
        .describe("featured, best_sellers, newest, price_desc or price_asc: offered on search in ca, gb and de only (the us, jp and kr search pages have no sort, and a sort sent there is refused). Omit for the site's own order."),
      ...gridBase(12),
      country,
    },
    post("search"),
  );

  server.tool(
    "get_titleist_category",
    `One category page of ${SITE} (e.g. /golf-balls/, /golf-clubs/golf-drivers/ or /golf-gear/golf-gloves/, as breadcrumbs link them): 24 items a page with the site's total, its filters with counts and its sorts (featured, best sellers, newest, price). Markets: ${MARKETS}. Returns store, country, language, currency, path, url, ${GRID_RETURNS}. ${PRICES} A path the store does not have is a charged 404. ${GRID_TIME} ${ONE}`,
    {
      path: z.string().min(2).max(300).optional()
        .describe("A category path as breadcrumbs and the site's menu link it, e.g. /golf-balls/ or /golf-clubs/golf-wedges/. Send path or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a category link on a Titleist store (its store picks the market)."),
      sort: z.enum(SORTS).optional()
        .describe("featured, best_sellers, newest, price_desc or price_asc on every store except jp, which has no newest. Omit for the site's own order; a sort the store does not offer is refused."),
      ...gridBase(24),
      country,
    },
    post("category"),
  );

  server.tool(
    "get_titleist_product",
    `One product as its page on ${SITE} gives it: the variant shown with its price, the unit the site writes after it (e.g. /dozen), stock status, the site's own words and its shipping estimate as written; every color, size, hand and play number with the site's own availability flags; promotion callouts as written; the product family; and, for clubs, the build choices (hand, loft, shaft maker, shaft model) with the upcharge the site shows for each (e.g. 375 and "(+$375)"). Upcharges are returned as shown and never added into a price. Markets: ${MARKETS}. Returns store, country, language, currency, requested, ${PRODUCT_FIELDS}, url, category, breadcrumbs [{name, url}], family [{pid, name, url, selected}], customize_url, notes. For another variant, call get_titleist_variant. ${NO_MORE} ${PRICES} A product the store does not offer is a charged 404. ${PAGE_TIME} ${ONE}`,
    {
      pid: z.union([z.string().min(2).max(41), z.number()]).optional()
        .describe("A product id: items[].pid of search_titleist or get_titleist_category, or the id ending a product link, e.g. 005PV1T (005PV1T-J on the Japan store). A club's id carries its build, e.g. 862C:CA-RH:CBW-4410: send it whole. A variant id also works. Send pid or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a Titleist store, e.g. https://www.titleist.com/product/pro-v1/005PV1T.html (its store picks the market)."),
      country,
    },
    post("product"),
  );

  server.tool(
    "get_titleist_variant",
    `One variant of a product on ${SITE}, as its page shows it when that color, size, hand or play number is picked: its own ids, its own price (a play number can cost more than the standard one), the site's stock status and words (e.g. Out of Stock Online) and its shipping estimate. Send variant_id, or master_id with options as get_titleist_product lists them. Markets: ${MARKETS}. Returns store, country, language, currency, requested, ${PRODUCT_FIELDS}, notes. ${NO_MORE} ${PRICES} A selection the store does not offer is a charged 404. ${CALL_TIME} ${ONE}`,
    {
      variant_id: z.string().min(2).max(41).optional()
        .describe("A variant id: pid of get_titleist_product or get_titleist_variant, or items[].swatches[].variant_id of a search, e.g. T2029S-H12. Send it alone."),
      master_id: z.string().min(2).max(41).optional()
        .describe("Or the product id (master_id of get_titleist_product), e.g. 005PV1T, with options."),
      options: z.record(z.string(), z.union([z.string().min(1).max(80), z.number()])).optional()
        .describe('With master_id: attribute -> value as get_titleist_product lists them (options[].attribute -> options[].values[].value), up to 6, e.g. {"color": "WHT", "playNumber": "12"} or {"hand": "Reg Rig", "size": "XL"}.'),
      country,
    },
    post("variant"),
  );

  server.tool(
    "get_titleist_suggestions",
    `What the search box of ${SITE} suggests for the words typed so far: its top products with their ids and the price text it shows (no price figure: the box does not mark members-only items, so search, category, product and variant give each item's price), and the term lists it shows. Markets: ${MARKETS}. Returns store, country, language, currency, query, count, products [{pid, name, url, price_text}], term_groups [{heading, terms}], notes. Send a pid to get_titleist_product. ${CALL_TIME} ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("Words typed into the search box so far, e.g. pro v. Required."),
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_titleist_fitters",
    `Club fitting centers, fitting partners, fitting events and retail partners near a ZIP or postal code, as the fitter locator of ${SITE} lists them: business name, address, distance (miles in the US and the UK, km in Canada), coordinates, the site's own flags, the location's fitting features, the business's website and booking page where the locator lists them, and the fitting event dates as written. Contacts are never returned: no phone, e-mail or contact name. Offered for the US, Canada and the UK only (the German, Japanese and Korean stores have no locator). Returns store, country, language, currency, location, radius, distance_unit, types, sort, total, count, type_counts [{type, name, count}], fitters [{id, name, address {street, city, region, postal_code, country}, distance, latitude, longitude, flags, features, location_attributes, rating, website, booking_url, event_count, events [{starts, ends}]}], notes. ${CALL_TIME} ${ONE}`,
    {
      location: z.string().min(2).max(80).optional()
        .describe("A ZIP or postal code, or a city and state, as the locator's box takes them, e.g. 60601, M5V 3L9 or Austin, TX. Send location or zip, not both."),
      zip: z.union([z.string().min(2).max(20), z.number()]).optional()
        .describe("Or a ZIP or postal code (same as location)."),
      radius: z.number().int().min(5).max(100).optional()
        .describe("One of 5, 10, 25, 50, 75 or 100, the locator's own choices (miles in us and gb, km in ca; default 50). Other values are refused."),
      types: z.array(z.enum(["fitting_center", "fitting_event", "premier_fitting_partner", "fitting_partner", "retail_partner"])).min(1).max(5).optional()
        .describe("Location types (the locator's checkboxes). Default fitting_center, fitting_event, premier_fitting_partner and fitting_partner (the locator's own default); retail_partner only when asked."),
      sort: z.enum(["type", "distance"]).optional()
        .describe("type (default, the locator's own order by location type) or distance."),
      country: z.enum(["us", "ca", "gb"]).optional()
        .describe("us (default), ca or gb: the store whose locator is asked."),
    },
    post("fitters"),
  );
}
