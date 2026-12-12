import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/subito.ts: Subito.it (Italy's classifieds site; EUR, Italian values). 1 credit on
// every tool. Rules the backend enforces and zod here does not: province needs region, town needs province;
// urgent_only and min_price / max_price only inside a category, whole euros, min not above max; the year, mileage,
// power and length sorts on the auto category only; ad takes id or url, naming the same ad; shop takes shop_id or url
// (its category, sort and page are read from the link and must not be sent again) and no query. A category, ad type
// or place Subito does not have is a charged 404. Usually 2 to 8 s, allow 60 s. No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const CREDITS = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "Subito.it, Italy's classifieds site (goods, cars, real estate, jobs)";
const MARKET = "Italy only: prices in EUR, values (titles, categories, conditions, attributes, places) in Italian as Subito gives them.";
const PRICES =
  "price is the asking price as shown by Subito (price_text is its own wording; on job ads the pay the ad states); null where the ad shows none. Savings are never computed.";
const PRIVACY =
  "Privacy: a private seller comes back as a Subito user id with is_business false only, never a name, phone, email or profile; a business keeps its business name and shop_id only. Phone numbers and email addresses typed into ad text are replaced with [phone removed] / [email removed].";
const TIME = "Usually 2 to 8 s; allow 60 s.";
const ITEM =
  "id, url, title, price, price_text, currency, ad_type {key, name}, category {id, name, slug, parent_id}, condition, date, urgent, location {region, province, province_code, town}, images, attributes [{key, name, value, parts}], shipping {shippable, tuttosubito, method, cost, cost_text, package_size, carriers}, advertiser {user_id, is_business, business_name, shop_id}";
const REGIONS = [
  "italia",
  "abruzzo",
  "basilicata",
  "calabria",
  "campania",
  "emilia-romagna",
  "friuli-venezia-giulia",
  "lazio",
  "liguria",
  "lombardia",
  "marche",
  "molise",
  "piemonte",
  "puglia",
  "sardegna",
  "sicilia",
  "toscana",
  "trentino-alto-adige",
  "umbria",
  "valle-d-aosta",
  "veneto",
] as const;
const SORTS = [
  "newest",
  "relevance",
  "price_asc",
  "price_desc",
  "year_asc",
  "year_desc",
  "mileage_asc",
  "mileage_desc",
  "power_asc",
  "power_desc",
  "length_asc",
  "length_desc",
] as const;

export function registerSubitoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/subito/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_subito",
    `Ads on ${SITE} for the words typed and the category or group, ad type (for sale, wanted, free, rent, holiday rent) and place chosen (all of Italy, a region, a province, a town): 30 ads a page with Subito's total and page count, its sorts (newest, relevance, price low or high; year, mileage, power and length on cars only), and its shippable-only, urgent-only, title-only and price filters. Cars, homes and jobs come with their own attributes as Subito lists them. Promoted showcase ads are not mixed in. ${MARKET} Returns site, country, language, currency, query, category, category_name, ad_type, region, region_name, province, province_name, town, town_name, sort (the order Subito applied), title_only, shippable_only, urgent_only, min_price, max_price, page, page_size, total, total_pages, has_more, count, items [{${ITEM}, snippet}], notes. ${PRICES} ${PRIVACY} A category, ad type or place Subito does not have is a charged 404; a filter Subito ignores is never passed on (an uncharged 502 after one retry). No radius search and no category-specific filters (car make or model, rooms). ${TIME} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Subito's search box, e.g. iphone 13. Leave out to list a category or place."),
      category: z.string().min(1).max(80).optional()
        .describe("A category or group as get_subito_categories lists it (slug), e.g. auto, appartamenti, telefonia, offerte-lavoro, or a group such as motori. Default: all categories."),
      ad_type: z.enum(["for_sale", "wanted", "free", "rent", "holiday_rent"]).optional()
        .describe("for_sale (default), wanted, free, rent or holiday_rent; camere-posti-letto defaults to rent and case-vacanza to holiday_rent. An ad type Subito does not offer in the category is a charged 404."),
      region: z.enum(REGIONS).optional()
        .describe("italia (default, the whole country) or one of the 20 regions as Subito writes them in its links."),
      province: z.string().min(1).max(80).optional()
        .describe("A province of the region as Subito writes it in its links, e.g. milano, roma or monza-e-della-brianza. Needs region."),
      town: z.string().min(1).max(80).optional()
        .describe("A town of the province as Subito writes it in its links, e.g. milano or sesto-san-giovanni. Needs province."),
      sort: z.enum(SORTS).optional()
        .describe("newest, relevance, price_asc or price_desc; year_*, mileage_*, power_* and length_* on the auto category only. Omit for Subito's own order."),
      shippable_only: z.boolean().optional().describe("true: only ads that can be shipped."),
      urgent_only: z.boolean().optional().describe("true: only ads marked urgent. Inside a category only."),
      title_only: z.boolean().optional().describe("true: match the words in ad titles only."),
      min_price: z.number().int().min(0).max(100000000).optional()
        .describe("Lowest price in whole euros. Inside a category only."),
      max_price: z.number().int().min(0).max(100000000).optional()
        .describe("Highest price in whole euros. Inside a category only."),
      page: z.number().int().min(1).max(500).optional().describe("Page, 1-500, 30 ads a page (default 1)."),
    },
    post("search"),
  );

  server.tool(
    "get_subito_ad",
    `One ad on ${SITE} by its id or link: title, description, price, condition, category, ad type, place to town level, date, photos, every attribute Subito lists (cars, homes, jobs included), the shipping the ad offers with Subito's own delivery options and costs as shown, whether the page offers payment on Subito, and the advertiser. ${MARKET} Returns site, country, language, currency, requested, ${ITEM}, description, availability, shop_url, payment_on_subito, shipping_options {to_door, to_pickup_point, couriers}, notes. ${PRICES} ${PRIVACY} An ad that was removed, sold or expired is a charged 404. ${TIME} ${CREDITS}`,
    {
      id: z.union([z.string().min(6).max(12), z.number().int().positive()]).optional()
        .describe("items[].id of search_subito: the number at the end of an ad link, e.g. 671625482. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an ad link on subito.it (items[].url of search_subito)."),
    },
    post("ad"),
  );

  server.tool(
    "get_subito_categories",
    `The category menu of ${SITE}, in Italian: its groups (motori, immobili, lavoro e servizi, elettronica and more) and all 43 categories, each with the slug to send to search_subito as category and the ad type Subito lists it under. ${MARKET} Returns site, country, language, currency, count, categories [{name, slug, ad_type, url, children}], notes. ${TIME} ${CREDITS}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_subito_shop",
    `A business's shop on ${SITE} by its shop id or link: business name, opening hours as it publishes them, its ad count and its ads, 30 a page, newest first or by price, with the shop's own category filter. Keyword search inside a shop is not offered (Subito does not apply it): use search_subito for words. ${MARKET} Returns site, country, language, currency, shop_id, name, url, opening_hours, category_id, sort, page, page_size, total, has_more, count, categories [{id, name}], items [{id, url, title, price, price_text, currency, category_id, specs, date, town, province_code, image, photo_count}], notes. ${PRICES} Contact names and contact details are never returned. A shop Subito does not have is a charged 404. ${TIME} ${CREDITS}`,
    {
      shop_id: z.union([z.string().min(1).max(9), z.number().int().positive()]).optional()
        .describe("items[].advertiser.shop_id of search_subito or get_subito_ad, e.g. 7429. Send shop_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a shop link on impresapiu.subito.it (shop_url of get_subito_ad); its category, sort and page are read from it and must not be sent again."),
      category_id: z.union([z.string().min(1).max(4), z.number().int().positive()]).optional()
        .describe("categories[].id of an earlier get_subito_shop answer: only the shop's ads in that category."),
      sort: z.enum(["newest", "price_asc"]).optional().describe("newest (default) or price_asc, the shop's own two orders."),
      page: z.number().int().min(1).max(200).optional().describe("Page, 1-200, 30 ads a page (default 1)."),
    },
    post("shop"),
  );
}
