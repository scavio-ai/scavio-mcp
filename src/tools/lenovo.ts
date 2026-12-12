import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/lenovo.ts: Lenovo's own shops (lenovo.com and its country shops: laptops, desktops,
// workstations, tablets, displays, accessories) plus Lenovo's US outlet (shop outlet), 34 countries / 40 country-languages
// (ca en / fr, ch de / fr / en, be fr / nl, th th / en, hk zh / en), each in its own language and currency; China is a
// separate site, not offered. 1 credit on every tool. Rules the backend enforces and zod here does not: language must be
// one the country has; shop outlet is country us only; suggestions come from the main shop only; search query must hold a
// letter or a digit, suggestions query 2 characters or more; filters keys are facet ids of an answer (they differ by shop),
// at most 8 facets and 10 values a facet; product takes exactly one of id or url, the url must be a product link on a
// Lenovo shop served here and country / language / shop must agree with it. Some configurable models answer by link only
// (by id a charged 404). An unknown product is a charged 404. Search and suggestions usually 2 to 6 s, product 5 to 12 s,
// allow 60 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "price_asc", "price_desc", "best_selling", "newest"] as const;

const SITE = "Lenovo's own shop (lenovo.com and its country shops)";
const MARKETS =
  "Shops by country: us (default, USD), ca (CAD; English, or French with language fr), gb (GBP), ie, de, at, fr, it, es, pt, nl, fi (EUR), be (EUR; French, or Dutch with language nl), ch (CHF; German, or French / English with language fr / en), dk (DKK), se (SEK), no (NOK), au (AUD), nz (NZD), in (INR), sg (SGD), my (MYR), ph (PHP), th (THB; Thai, or English with language en), hk (HKD; Chinese, or English with language en), tw (TWD), jp (JPY), kr (KRW), br (BRL), mx (MXN), ar (ARS), cl (CLP), co (COP) or pe (PEN), each in its own language and currency. China is a separate site and is not offered.";
const OUTLET =
  "shop outlet is Lenovo's US outlet (country us only): one row per unit, with its condition and, on the product, its serial number.";
const PRICES =
  "Prices are as shown by Lenovo in the shop's currency: price is the price it shows now and list_price the list price it shows next to it; savings, savings_percent and instant_savings are Lenovo's own figures; where it names an eCoupon, coupon_code, coupon_savings and price_without_coupon are as it shows them and price already includes it. Savings are never computed; member, education and other sign-in prices are never returned.";
const STOCK =
  "status is the status Lenovo shows (an item marked Available whose stock code is not 1 shows as Temporarily Unavailable, as on the site), available is true when it shows Available, inventory_status is the site's own stock code; ships_text is Lenovo's own delivery text, as shown without a ZIP code. There are no unit counts.";
const TYPES =
  "type is model (a ready-made model), build_your_own (a configurable model at its starting configuration), accessory, third_party, subscription, bundle, series, service or machine_type. rating is {average, count} as Lenovo shows it.";
const ITEM =
  "{id, type, type_code, name, url, image, price, list_price, savings, savings_percent, instant_savings, coupon_code, price_without_coupon, coupon_savings, order_limit_text, status, marketing_status, available, inventory_status, ships_text, ready_to_ship, preorder, outlet, condition, rating, specs [{name, value}], flags, special_offers, series_id, category_path, models_count}";
const TIME = "Usually 2 to 6 s; allow 60 s.";
const PRODUCT_TIME = "Usually 5 to 12 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Lenovo.";

const country = z.string().min(2).max(10).optional()
  .describe("us (default), ca, gb, ie, de, at, fr, it, es, pt, nl, fi, be, ch, dk, se, no, au, nz, in, sg, my, ph, th, hk, tw, jp, kr, br, mx, ar, cl, co or pe: the shop, in its own language and currency.");
const language = z.string().min(2).max(10).optional()
  .describe("Only where the shop has several languages: ca en (default) or fr; ch de (default), fr or en; be fr (default) or nl; th th (default) or en; hk zh (default) or en. Every other shop has one; leave it out.");
const shop = z.enum(["main", "outlet"]).optional()
  .describe("main (default) or outlet: Lenovo's US outlet (country us only).");
const filterValue = z.string().min(1).max(120);

export function registerLenovoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/lenovo/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_lenovo",
    `What ${SITE} finds for the words typed: laptops, desktops, workstations, tablets, displays, accessories and software. Up to 60 rows a page (20 by default, as on Lenovo's own page) with the site's total, the price as shown, the list price and Lenovo's own savings and eCoupon figures, the status and delivery text it shows, key specs, flags and the star rating with its review count; the site's filters with counts (memory, screen size, processor, storage, price, brand, graphics, product type, availability and more) and its five sorts. ${OUTLET} ${MARKETS} Returns store, country, language, currency, shop, query, sort, filters, unmatched_filters, page, page_size, total, total_pages, count, has_more, items [${ITEM}], facets [{id, name, type, options [{value, name, count}]}], sorts, notes. Send items[].id to get_lenovo_product. ${PRICES} ${STOCK} ${TYPES} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into Lenovo's search box, or a product code, e.g. thinkpad. Lenovo's search also matches related words."),
      country,
      language,
      shop,
      sort: z.enum(SORTS).optional()
        .describe("recommended (default, the site's own order), price_asc, price_desc, best_selling or newest."),
      filters: z.record(z.string(), z.union([filterValue, z.array(filterValue).max(10)])).optional()
        .describe('The site\'s own filters, one value or a list per facet (several values of one facet match any of them): facets[].id to facets[].options[].value of an answer, e.g. {"lengs_US_Memory_facet_704": ["16 GB", "32 GB"]}. Facet ids differ by shop: take them from an answer of the same shop. At most 8 facets and 10 values a facet. Values Lenovo did not apply come back in unmatched_filters.'),
      page: z.number().int().min(1).max(100).optional()
        .describe("The page of results, 1 to 100 (default 1)."),
      page_size: z.number().int().min(1).max(60).optional()
        .describe("Rows per page, 1 to 60 (default 20, as on Lenovo's own page)."),
    },
    post("search"),
  );

  server.tool(
    "get_lenovo_product",
    `One product of ${SITE} by its code or link: every field of a search row (price, list price, savings and eCoupon figures as shown, status, delivery text, key specs, rating) plus the spec tables of its product page, its breadcrumbs, the series name and the price, availability and condition the product page itself declares. Outlet items come with their serial number and condition. A series code (LEN...) answers the model Lenovo shows for that series. ${MARKETS} Returns store, country, language, currency, shop, requested, product {${ITEM.slice(1, -1)}, series_name, serial_number, breadcrumbs, tech_specs [{group, specs [{name, value}]}], specs_for, page_offer {price, currency, availability, condition}}, notes. ${PRICES} ${STOCK} ${TYPES} Some configurable models are not listed by Lenovo's search: by link they answer from their product page alone (no savings, eCoupon, stock code or delivery text), by id they are a charged 404 that asks for the link. A product the shop does not have is a charged 404. ${PRODUCT_TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(4).max(40).optional()
        .describe("Lenovo's product code: items[].id of search_lenovo or products[].id of get_lenovo_suggestions (a model, a configurable model, an accessory, an outlet item or a series code), e.g. 83KT001TUS. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on a Lenovo shop served here, e.g. https://www.lenovo.com/us/en/p/laptops/ideapad/ideapad-2-in-1-series/lenovo-ideapad-5-2-in-1-gen-10-14-inch-amd/83kt001tus; its shop is read from it (country / language / shop, when sent, must agree)."),
      country,
      language,
      shop,
    },
    post("product"),
  );

  server.tool(
    "get_lenovo_suggestions",
    `What the search box of ${SITE} suggests for the words typed so far: the search words it completes and the products it suggests, each with its code, link, image, the price text it shows (starting_at true when it is a starting price) and the star rating with its review count. Main shop only (not the outlet). Send a product id to get_lenovo_product, a completion to search_lenovo. ${MARKETS} Returns store, country, language, currency, shop, query, count, completions, products [{id, name, url, image, price_text, starting_at, rating}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(2).max(60).describe("The words typed so far, 2 characters or more, e.g. thinkpad x1."),
      country,
      language,
    },
    post("suggestions"),
  );
}
