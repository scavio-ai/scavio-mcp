import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/kleinanzeigen.ts: Kleinanzeigen (kleinanzeigen.de), Germany's classifieds
// marketplace. One market, Germany in EUR, values in German as the site gives them: there is no country or language
// param. Four tools, 1 credit each. Rules the backend enforces and zod here does not: search needs query, category_id
// or both; query needs a letter or digit; category_id must be an id categories lists; radius_km needs location_id;
// min_price not above max_price; a page above 50 is a refused 400 naming the cap; ad takes exactly one of id or url (an
// ad link on kleinanzeigen.de). A removed or expired ad is a charged 404. One backend time constant: TIME. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "Kleinanzeigen (kleinanzeigen.de), Germany's classifieds marketplace, formerly eBay Kleinanzeigen";
const MARKET =
  "Germany only: prices in EUR, values (titles, categories, attributes, places) in German as Kleinanzeigen gives them.";
const PRICES =
  "Prices are as shown on Kleinanzeigen: price_type is negotiable (VB, Verhandlungsbasis), fixed or give_away (Zu verschenken) and price_text is the page's own wording (VB alone: the seller names no amount, price null). earlier_price is the seller's own earlier price as the page shows it, never a discount claim. Savings are never computed.";
const PRIVACY =
  "Privacy: private sellers' names are never returned. A private seller is a Kleinanzeigen user id and seller type only; a commercial seller adds its Kleinanzeigen shop name and link where the page shows a shop (null otherwise). No first names, avatars, phone numbers, emails or street addresses. Phone numbers, email addresses and IBANs written into titles and descriptions are replaced with [phone removed] / [email removed] / [iban removed].";
const TIME = "Usually 15 to 25 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Kleinanzeigen or eBay.";
const ROW =
  "id, url, title, description, price, price_type, price_text, earlier_price, earlier_price_text, currency, wanted, postcode, town, distance_km, date, top_ad, shipping_possible, buy_now, attributes, images, seller {type, user_id, shop_name, shop_url}";

const numericId = (digits: number) =>
  z.union([z.number().int().positive().max(10 ** digits - 1), z.string().regex(new RegExp(`^\\d{1,${digits}}$`))]);

export function registerKleinanzeigenTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/kleinanzeigen/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_kleinanzeigen",
    `Ads on ${SITE}, for the words typed and the category, place and radius chosen, with Kleinanzeigen's filters (offered or wanted ads, private or commercial sellers, shipping possible or pickup only, Direkt kaufen (buy now), a price range in EUR) and its sorts (relevance, newest, price low or high): about 25 ads a page, pages 1 to 50 (Kleinanzeigen shows at most 50 pages per search), with the result count the page states. Cars, homes and jobs come with their short attributes as the result list shows them. ${MARKET} Returns site, country, language, currency, query, category_id, location_id, radius_km, ad_type, seller_type, shipping, buy_now_only, min_price, max_price, sort, page, total, has_more, url, count, items [{${ROW}}], notes. items come in the order Kleinanzeigen shows them, top ads (top_ad true) included as the page places them; date is as the page shows it (Heute / Gestern with a time, else a date); distance_km is the site's distance from the place, given with location_id and radius_km. Send items[].id to get_kleinanzeigen_ad for the full description, every attribute, the category path and the shipping line. ${PRICES} ${PRIVACY} A page above 50 is a refused 400: narrow the search (category, place, price) to reach more ads. Not offered: facet counts, a distance sort, carrier and per-category filters (car make, rooms), other countries. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Kleinanzeigen's search box, e.g. fahrrad. Send query, category_id or both."),
      category_id: numericId(5).optional()
        .describe("A category id as get_kleinanzeigen_categories lists it (categories[].id or children[].id), e.g. 217 (Fahrräder & Zubehör), 216 (Autos) or 173 (Smartphones). Default: all categories."),
      location_id: numericId(7).optional()
        .describe("locations[].id of get_kleinanzeigen_locations, e.g. 3331 (Berlin) or 6411 (München). Default: all of Germany."),
      radius_km: z.union([
        z.literal(5), z.literal(10), z.literal(20), z.literal(30), z.literal(50), z.literal(100), z.literal(150), z.literal(200),
      ]).optional()
        .describe("Radius around location_id in km: 5, 10, 20, 30, 50, 100, 150 or 200. Needs location_id; without it the place itself is searched."),
      ad_type: z.enum(["offered", "wanted"]).optional()
        .describe("offered or wanted (Gesuche). Default: both."),
      seller_type: z.enum(["private", "commercial"]).optional()
        .describe("private or commercial. Default: both."),
      shipping: z.enum(["yes", "no"]).optional()
        .describe("yes (shipping possible) or no (pickup only). Default: both."),
      buy_now_only: z.boolean().optional()
        .describe("true: only ads with Kleinanzeigen's Direkt kaufen (buy now) option."),
      min_price: z.number().int().min(0).max(100000000).optional().describe("Lowest price in whole euros."),
      max_price: z.number().int().min(0).max(100000000).optional().describe("Highest price in whole euros."),
      sort: z.enum(["relevance", "newest", "price_asc", "price_desc"]).optional()
        .describe("relevance (default, Kleinanzeigen's own order), newest, price_asc or price_desc."),
      page: z.number().int().min(1).max(50).optional()
        .describe("Page, 1-50, about 25 ads a page (default 1). Kleinanzeigen shows at most 50 pages per search."),
    },
    post("search"),
  );

  server.tool(
    "get_kleinanzeigen_ad",
    `One ad on ${SITE} by its id or link: title, price with its price type and the seller's earlier price as shown, offered or wanted, condition and every attribute in the ad's detail list (cars, homes and jobs included), the ticked features, the category path with ids, the place (postcode, town, district, state), the date shown, the description, the photos, the shipping line as shown with the cost it names, whether the ad offers Direkt kaufen (buy now) and the seller. ${MARKET} Returns site, country, language, currency, requested, id, url, title, price, price_type, price_text, earlier_price, earlier_price_text, ad_type, condition, attributes [{name, value}], features, category {id, name, parent_id, path [{id, name, url}]}, location {postcode, town, district, state, location_id}, date, description, images, shipping {possible, text, cost_from}, buy_now, seller {type, user_id, business_name, shop_url}, notes. buy_now is null where the page shows no purchase option; location.location_id can be sent to search_kleinanzeigen. View counts and a sold or reserved state are not returned. ${PRICES} ${PRIVACY} An ad that was removed or expired is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.union([z.string().min(6).max(12), z.number().int().positive()]).optional()
        .describe("items[].id of search_kleinanzeigen: the number in an ad link, e.g. 3226354265. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an ad link on kleinanzeigen.de (items[].url of search_kleinanzeigen), e.g. https://www.kleinanzeigen.de/s-anzeige/woom-4-explorer-20-zoll-kinderfahrrad-magnetic-blue/3591749951-217-1146."),
    },
    post("ad"),
  );

  server.tool(
    "get_kleinanzeigen_categories",
    `The category list of ${SITE}, in German: every top category (Auto, Rad & Boot, Immobilien, Elektronik, Jobs and more) with its sub-categories, each with the id to send to search_kleinanzeigen as category_id and the ad count the page shows. ${MARKET} Returns site, country, language, currency, count, categories [{id, name, url, count, children [{id, name, url, count}]}], notes. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_kleinanzeigen_locations",
    `The places ${SITE} suggests for a town, district or postcode, as the site names them (town or district, then the state or the town), each with the id to send to search_kleinanzeigen as location_id, with radius_km for the area around it. ${MARKET} Returns site, country, language, currency, query, count, locations [{id, name}], notes. A text the site suggests no place for answers count 0. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(2).max(60)
        .describe("A town, district or postcode as typed into Kleinanzeigen's place box (at least 2 characters), e.g. München or 80331."),
    },
    post("locations"),
  );
}
