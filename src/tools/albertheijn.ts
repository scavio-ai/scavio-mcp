import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/albertheijn.ts: Albert Heijn (ah.nl, the Netherlands, country nl; ah.be, Belgium,
// country be; Dutch, EUR). 1 credit a call. Rules the backend enforces and zod here does not: product takes product_id
// or url; bonus-group takes promotion_id or url; category takes category_id, slug or url; store takes store_id or url.
// No zod `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike / recommended
// prices and promotions are returned as shown by Albert Heijn; Scavio computes no saving.

export function registerAlbertHeijnTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/albertheijn/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_albertheijn",
    "Search Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request. query, page, sort (the shop's 11 orders) and the shop's own filters: brand, diet, allergy, nutri_score, price_range, category_id, bonus. Returns store, country, currency, language, query, sort, page, page_size (36), filters, total, total_pages, has_more, count, items [{position, product_id (the input of get_albertheijn_product, e.g. wi441199), title, brand, size, url, image, gtin, price (a number in EUR: the price shown now, a Bonus price where one applies to the item), was_price (the struck-through price as shown), member_price {price, text, card, start, end} (a Gall & Gall customer-card price, returned apart; null otherwise), promotion {text (e.g. 2e Halve Prijs, 2 + 1 gratis, VOOR 1.29), subtitle, type, segment, theme, card_offer, was_price_shown, product_count, multi_item, labels, start, end, tiered_offers}, nutri_score, icons, shop (AH, ETOS, GALL), sponsored, orderable, max_units, availability_label, category_ids, variant, variant_ids}], facets [{name, input, type, values [{value, label, count, selected}]}] (the shop's filter lists with counts; input names the request field that applies a value), quick_filters, related_categories [{category_id, name, slug, url}], sorts, notes. Bonus and was prices are listed as shown by Albert Heijn; no saving is computed. Not available: store prices (Albert Heijn's online price is national per market), search suggestions, postcode store search, the personal Bonus Box and reviews (product pages carry none). 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(200)
        .describe("Search text, as typed in the shop's search box (Dutch product names work best). Example: melk."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (default 1), 36 products a page; total_pages says how deep the list goes."),
      sort: z.enum(["RELEVANCE", "PRICE_LOW_HIGH", "PRICE_HIGH_LOW", "NUTRI_SCORE_A_E", "CALORIES_LOW_HIGH", "SUGAR_LOW_HIGH", "CARBOHYDRATE_LOW_HIGH", "FAT_LOW_HIGH", "SALT_LOW_HIGH", "PROTEIN_HIGH_LOW", "FIBER_HIGH_LOW"]).optional()
        .describe("The shop's own orders: RELEVANCE (default), PRICE_LOW_HIGH, PRICE_HIGH_LOW, NUTRI_SCORE_A_E, CALORIES_LOW_HIGH, SUGAR_LOW_HIGH, CARBOHYDRATE_LOW_HIGH, FAT_LOW_HIGH, SALT_LOW_HIGH, PROTEIN_HIGH_LOW, FIBER_HIGH_LOW."),
      brand: z.string().min(1).max(80).optional()
        .describe("Brand filter: one value as facets returns it (facets[].values[].value). Example: la-palma."),
      diet: z.string().min(1).max(80).optional()
        .describe("Diet filter (e.g. biologisch, vegetarisch, laag-suiker): one value as facets returns it (facets[].values[].value)."),
      allergy: z.string().min(1).max(80).optional()
        .describe("Allergy filter (e.g. zonder-gluten, zonder-lactose): one value as facets returns it (facets[].values[].value)."),
      nutri_score: z.enum(["a", "b", "c", "d", "e"]).optional()
        .describe("Nutri-Score filter: a to e."),
      price_range: z.string().min(5).max(20).optional()
        .describe("Price band as facets returns it, in euro cents: \"[100,200)\" is 1.00 to 2.00 EUR."),
      category_id: z.number().int().positive().optional()
        .describe("Product type filter: a facets Soort value (a category id)."),
      bonus: z.boolean().optional()
        .describe("true: keep the products with a Bonus offer this week."),
    },
    post("search"),
  );

  server.tool(
    "get_albertheijn_product",
    "One Albert Heijn product in full, by product id or link (Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request.): store, country, currency, language, product_id_requested, product_id, hq_id, gtin13, gtin14, title, brand, size, url, image, price, was_price, member_price, unit_price {price, unit (KG, LT, ST)}, is_bonus, promotion (with the Bonus start and end dates as shown), price_valid_from, price_valid_until, in_stock, orderable, max_units, availability_label, nutri_score, icons, properties [{code, values}], variant, variants [{product_id, label, url}], description, description_details [{label, value}] (e.g. alcohol percentage), contents, contents_details, logos (quality marks), ingredients, allergens {contains, may_contain, other}, nutrition {columns, rows [{name, values}], footnote}, storage, usage [{label, values}], origin {text, calendar [{month, origin}]}, supplier {name, address, phone, websites} (the producer's published business contact), notes. An id the shop does not have is a charged 404. Bonus and was prices are listed as shown by Albert Heijn; no saving is computed. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      product_id: z.union([z.string().min(2).max(12), z.number().int().positive()]).optional()
        .describe("An Albert Heijn product id (items[].product_id, e.g. wi441199)."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a product link: https://www.ah.nl/producten/product/wi<id>/<name> (or ah.be). A link with its name answers faster than an id alone."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
    },
    post("product"),
  );

  server.tool(
    "get_albertheijn_bonus",
    "The weekly Bonus offers of Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request. Returns store, country, currency, language, week, period {week, start, end}, bonus_periods [{week, start, end, current, next_week_visible_from}], category, categories [{id, title, type, taxonomy_id, count}], count, promotions [{position, bonus_category_id, promotion_id (the input of get_albertheijn_bonus_group), title, subtitle, category, type (NATIONAL, AHONLINE, ETOS, GALL, GALLCARD, INCENTIVE), segment, store_only, card_offer, product_count, size, start, end, period_text, labels, example_text, exception_rule, extra_descriptions, price, was_price, member_price, url, image, product (one-product promotions: product_id, title, brand, gtin, gtin_revisions, price...)}], notes. week reads the current or (from midweek) next week; category keeps one Bonus category. The personal Bonus Box is not included. Bonus and was prices are listed as shown by Albert Heijn; no saving is computed. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
      week: z.number().int().min(1).max(53).optional()
        .describe("Bonus week number (bonus_periods[].week): the current week by default; the shop also shows next week from midweek."),
      category: z.string().min(1).max(80).optional()
        .describe("Keep one Bonus category (categories[].id, e.g. kaas, ETOS, GALL)."),
    },
    post("bonus"),
  );

  server.tool(
    "get_albertheijn_bonus_group",
    "The products in one Bonus promotion (e.g. 1+1 gratis on a range), by promotion id or link (Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request.): store, country, currency, language, promotion_id, promotion {promotion_id, title, category, type, segment, store_only, card_offer, product_count, start, end, labels, price, was_price, member_price, url, image...}, url, count, items [{position, product_id (the input of get_albertheijn_product, e.g. wi441199), title, brand, size, url, image, gtin, price (a number in EUR: the price shown now, a Bonus price where one applies to the item), was_price (the struck-through price as shown), member_price {price, text, card, start, end} (a Gall & Gall customer-card price, returned apart; null otherwise), promotion {text (e.g. 2e Halve Prijs, 2 + 1 gratis, VOOR 1.29), subtitle, type, segment, theme, card_offer, was_price_shown, product_count, multi_item, labels, start, end, tiered_offers}, nutri_score, icons, shop (AH, ETOS, GALL), sponsored, orderable, max_units, availability_label, category_ids, variant, variant_ids, gtin_revisions}], notes. Promotion ids are per market (ah.nl and ah.be ids differ): an id the market does not have is a charged 404. Bonus and was prices are listed as shown by Albert Heijn; no saving is computed. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      promotion_id: z.union([z.string().min(1).max(14), z.number().int()]).optional()
        .describe("A Bonus promotion id (bonus promotions[].promotion_id; some carry a leading minus, e.g. -22728). Ids are per market. Example: 833037."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a Bonus group link: https://www.ah.nl/bonus/groep/<id> (or ah.be)."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
      week: z.number().int().min(1).max(53).optional()
        .describe("The Bonus week the promotion belongs to (default: the current week)."),
    },
    post("bonus-group"),
  );

  server.tool(
    "get_albertheijn_categories",
    "The top-level product categories of Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request. Returns store, country, currency, language, count, categories [{category_id, name, slug, product_count, subcategory_count, url}], notes. category_id + slug are the input of get_albertheijn_category, whose answer lists the subcategories. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
    },
    post("categories"),
  );

  server.tool(
    "get_albertheijn_category",
    "One Albert Heijn category's products by category_id + slug (from categories or subcategories) or link, with sort and paging (Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request.): store, country, currency, language, category {category_id, name, slug}, url, breadcrumbs, sort, page, page_size (36), total, total_pages, has_more, count, items [{position, product_id (the input of get_albertheijn_product, e.g. wi441199), title, brand, size, url, image, gtin, price (a number in EUR: the price shown now, a Bonus price where one applies to the item), was_price (the struck-through price as shown), member_price {price, text, card, start, end} (a Gall & Gall customer-card price, returned apart; null otherwise), promotion {text (e.g. 2e Halve Prijs, 2 + 1 gratis, VOOR 1.29), subtitle, type, segment, theme, card_offer, was_price_shown, product_count, multi_item, labels, start, end, tiered_offers}, nutri_score, icons, shop (AH, ETOS, GALL), sponsored, orderable, max_units, availability_label, category_ids, variant, variant_ids}], subcategories [{category_id, name, slug, url}], facets [{name, input, type, values [{value, label, count, selected}]}] (the shop's filter lists with counts; input names the request field that applies a value), sorts, notes. A wrong slug or an id the shop does not have is a charged 404. Bonus and was prices are listed as shown by Albert Heijn; no saving is computed. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category_id: z.number().int().positive().optional()
        .describe("A category id from categories[] or subcategories[]. Example: 6401."),
      slug: z.string().min(1).max(120).optional()
        .describe("That category's slug, exactly as categories[] or subcategories[] gives it (a wrong slug is a not-found). Example: groente-aardappelen."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a category link: https://www.ah.nl/producten/<id>/<slug> (or ah.be)."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (default 1), 36 products a page; total_pages says how deep the list goes."),
      sort: z.enum(["RELEVANCE", "PRICE_LOW_HIGH", "PRICE_HIGH_LOW", "NUTRI_SCORE_A_E", "CALORIES_LOW_HIGH", "SUGAR_LOW_HIGH", "CARBOHYDRATE_LOW_HIGH", "FAT_LOW_HIGH", "SALT_LOW_HIGH", "PROTEIN_HIGH_LOW", "FIBER_HIGH_LOW"]).optional()
        .describe("The shop's own orders: RELEVANCE (default), PRICE_LOW_HIGH, PRICE_HIGH_LOW, NUTRI_SCORE_A_E, CALORIES_LOW_HIGH, SUGAR_LOW_HIGH, CARBOHYDRATE_LOW_HIGH, FAT_LOW_HIGH, SALT_LOW_HIGH, PROTEIN_HIGH_LOW, FIBER_HIGH_LOW."),
    },
    post("category"),
  );

  server.tool(
    "get_albertheijn_stores",
    "Every Albert Heijn store in a city or town (Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request.): store, country, currency, language, city, total, count, stores [{position, store_id (the input of get_albertheijn_store), format (AH, AH to go, AH XL), store_type, address {street, house_number, house_number_extra, city, country_code}, latitude, longitude, opening_days [{date, open, close, closed}] (this week and next, holiday hours as dated by the shop)}], notes. A city with no Albert Heijn store is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      city: z.string().min(2).max(80)
        .describe("A city or town (e.g. Amsterdam, Den Haag, Utrecht; in be: Antwerpen, Gent, Brussel)."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
    },
    post("stores"),
  );

  server.tool(
    "get_albertheijn_store",
    "One Albert Heijn store's page by store id or link (Albert Heijn: ah.nl (the Netherlands; country nl, the default) or ah.be (Belgium; country be), in Dutch, prices in EUR. Scavio fetches the public Albert Heijn page on request.): store, country, currency, language, store_id_requested, store_id, name, address_line, street, postal_code, city, country_code, phone (the store's published business line), latitude, longitude, opening_days [{date, open, close, closed}], services [{code, name}] (e.g. parcel pickup, ATM, Gall & Gall, self-scan), url, notes. An id the shop does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      store_id: z.union([z.string().min(1).max(6), z.number().int().positive()]).optional()
        .describe("An Albert Heijn store id (stores[].store_id). Example: 1177."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a store link: https://www.ah.nl/winkels/nederland/<city>/<street>/<id> (or ah.be /winkels/belgie/...)."),
      country: z.enum(["nl", "be"]).optional()
        .describe("nl (default): Albert Heijn Netherlands, ah.nl. be: Albert Heijn Belgium, ah.be. Both in Dutch with prices in EUR; prices, Bonus offers and promotion ids differ per market. 1 credit a call."),
    },
    post("store"),
  );
}
