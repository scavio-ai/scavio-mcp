import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/jumbo.ts: Jumbo Supermarkten (jumbo.com, the Dutch supermarket chain; the
// Netherlands only, EUR). 1 credit a call. Rules the backend enforces and zod here does not: product takes sku or url;
// offer takes promotion_id or url; store takes store_id or url. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call. Prices, was / strike / recommended prices and promotions are returned as shown by
// Jumbo Supermarkten; Scavio computes no saving.

export function registerJumboTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/jumbo/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_jumbo",
    "Search Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request. query, with category, brand, on_offer and attribute filters as the facets return them, sort (popularity, price_asc, price_desc, unit_price_asc) and page. Returns store, country (nl), currency (EUR), language (nl-NL), query, filters_applied {category, brand, on_offer, filters}, sort, page, page_size (24), total, total_pages, has_more, count, items [{position, sku (the input of get_jumbo_product), title, brand, size, category, url, image, price (the regular price), promo_price (the offer price as shown by Jumbo; null on a multibuy such as 2 voor 3,99, whose text is in promotions[].tags), unit_price, unit (l, kg or pieces), currency, available, availability, availability_label, availability_reason, stock_limit, orderable, max_quantity, freshness, badges, promotions [{promotion_id, title, group (Week or Seizoen), tags (e.g. 10% korting, 2e halve prijs, Alleen online), start and end as the row shows them {weekday, day, month} (no year), period_text, kies_en_mix, max_promotion_quantity, url}], sponsored, retail_set, set_products [{sku, title, size}] (a bundle sold as one item; its price is null when the page shows none)}], facets [{key, name, multi_select, values [{id, name, count, selected, apply}]}] (the shop's filter lists with counts; apply holds the request fields that select a value: category, brand, on_offer or filters), notes. A search with no match answers 200 with count 0. Prices are euro as decimal numbers, converted from the cents in Jumbo's page data; Jumbo's online prices are national, not per store. Not available: search suggestions, postcode store search, reviews (Jumbo shows none), personal Jumbo Extra's offers (they need a card) and per-store prices (Jumbo's online prices are national). Jumbo Belgium has no online shop. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(100)
        .describe("Search text, as typed in the shop's search box (Dutch product names work best). Example: melk."),
      category: z.string().min(1).max(400).optional()
        .describe("Narrow the search to one category path (facets key category, values[].apply.category, e.g. zuivel,-boter-en-eieren)."),
      brand: z.string().min(1).max(120).optional()
        .describe("One brand, as the brand facet returns it (facets key Merken, values[].apply.brand). Example: douwe-egberts."),
      on_offer: z.boolean().optional()
        .describe("true: the products the shop lists as on offer (its Aanbiedingen filter)."),
      filters: z.array(z.string().min(3).max(120)).max(10).optional()
        .describe("Up to 10 attribute filters as the facets return them (\"Group:Value\", values[].apply.filters), e.g. Dieetvoorkeur:Biologisch or Lactosevrije melk:Ja. Values of one group widen the list; different groups narrow it. Example: [\"Dieetvoorkeur:Biologisch\"]."),
      sort: z.enum(["popularity", "price_asc", "price_desc", "unit_price_asc"]).optional()
        .describe("popularity (default), price_asc, price_desc or unit_price_asc (price per kg / l / piece, low to high): the shop's own four orders."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page (default 1), 24 products a page; total_pages says how deep the list goes."),
    },
    post("search"),
  );

  server.tool(
    "get_jumbo_product",
    "One Jumbo product in full, by sku or link (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), sku_requested, sku, gtin13, title, brand, size, category, breadcrumbs [{name, category}], url, image, price (the regular price), promo_price, old_price and new_price (as shown by Jumbo when the page shows both), unit_price, unit, unit_price_text, currency, promotions [{promotion_id, tags, validity_text (e.g. Geldig van wo 2 t/m di 8 dec), conditions, url}], ingredients, allergens {contains, may_contain}, nutrition {columns (per 100 g / ml, per portion, % of the reference intake, as the page heads them), rows [{name, values}], notes}, storage, preparation, origin [{label, value}], manufacturer {website, address, phone} (the brand owner's published business contact), other_products [{sku, title, url, price, promo_price, unit_price, unit, labels}], notes. Prices are euro as decimal numbers, converted from the cents in Jumbo's page data; Jumbo's online prices are national, not per store. A sku Jumbo does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      sku: z.string().min(2).max(16).optional()
        .describe("A Jumbo sku (items[].sku: digits then letters, e.g. 293407STK)."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a product link: https://www.jumbo.com/producten/<name>-<sku>."),
    },
    post("product"),
  );

  server.tool(
    "get_jumbo_offers",
    "Jumbo's current offers, as the offers page shows them (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), url, count (distinct promotions), groups (count per group: Week, Seizoen), periods [{period_id, title, subtitle, start, active, sections [{section, aisle (null for the highlighted offers), count, promotions [{promotion_id, title, subtitle, group (Week or Seizoen), tags, start, end (full ISO times), validity_text, period_text, conditions, age_restriction (e.g. NIX18), kies_en_mix, sponsored, store_text, image, url}]}]}], notes. promotion_id is the input of get_jumbo_offer. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
    },
    post("offers"),
  );

  server.tool(
    "get_jumbo_offer",
    "The products in one Jumbo promotion (e.g. Campina, Optimel en Vifit: 10% korting), by promotion id or link (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), promotion_id, promotion {promotion_id, title, subtitle, group (Week or Seizoen), tags, start, end (full ISO times), validity_text, period_text, conditions, age_restriction (e.g. NIX18), kies_en_mix, sponsored, store_text, image, url}, products_listed, count, items [{position, sku (the input of get_jumbo_product), title, brand, size, category, url, image, price (the regular price), promo_price (the offer price as shown by Jumbo; null on a multibuy such as 2 voor 3,99, whose text is in promotions[].tags), unit_price, unit (l, kg or pieces), currency, available, availability, availability_label, availability_reason, stock_limit, orderable, max_quantity, freshness, badges, promotions [{promotion_id, title, group (Week or Seizoen), tags (e.g. 10% korting, 2e halve prijs, Alleen online), start and end as the row shows them {weekday, day, month} (no year), period_text, kies_en_mix, max_promotion_quantity, url}], sponsored, retail_set, set_products [{sku, title, size}] (a bundle sold as one item; its price is null when the page shows none)}], notes. Prices are euro as decimal numbers, converted from the cents in Jumbo's page data; Jumbo's online prices are national, not per store. A promotion id Jumbo does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      promotion_id: z.union([z.string().min(3).max(40), z.number().int().positive()]).optional()
        .describe("A Jumbo promotion id (offers promotions[].promotion_id, e.g. 3024022 or wa49_rollade)."),
      url: z.string().min(20).max(400).optional()
        .describe("Or an offer link: https://www.jumbo.com/aanbiedingen/<name>/<id>."),
    },
    post("offer"),
  );

  server.tool(
    "get_jumbo_categories",
    "The Jumbo category tree one level at a time (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), category, category_id, name, url, total_products, breadcrumbs, count, subcategories [{category_id, name, count, category, url, image}] (category is the input of get_jumbo_category and of categories), notes. A path Jumbo does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category: z.string().min(1).max(400).optional()
        .describe("A category path to list the level under it (default: the top level)."),
    },
    post("categories"),
  );

  server.tool(
    "get_jumbo_category",
    "One Jumbo category's products by category path or link, with brand, on_offer and attribute filters, sort and paging (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), category, category_id, name, url, breadcrumbs [{name, category}], subcategories, filters_applied {category, brand, on_offer, filters}, sort, page, page_size (24), total, total_pages, has_more, count, items [{position, sku (the input of get_jumbo_product), title, brand, size, category, url, image, price (the regular price), promo_price (the offer price as shown by Jumbo; null on a multibuy such as 2 voor 3,99, whose text is in promotions[].tags), unit_price, unit (l, kg or pieces), currency, available, availability, availability_label, availability_reason, stock_limit, orderable, max_quantity, freshness, badges, promotions [{promotion_id, title, group (Week or Seizoen), tags (e.g. 10% korting, 2e halve prijs, Alleen online), start and end as the row shows them {weekday, day, month} (no year), period_text, kies_en_mix, max_promotion_quantity, url}], sponsored, retail_set, set_products [{sku, title, size}] (a bundle sold as one item; its price is null when the page shows none)}], facets [{key, name, multi_select, values [{id, name, count, selected, apply}]}] (the shop's filter lists with counts; apply holds the request fields that select a value: category, brand, on_offer or filters), notes. Prices are euro as decimal numbers, converted from the cents in Jumbo's page data; Jumbo's online prices are national, not per store. A path Jumbo does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category: z.string().min(1).max(400)
        .describe("A category path (categories subcategories[].category, e.g. koffie-en-thee or koffie-en-thee/koffiebonen) or a jumbo.com/producten/... category link."),
      brand: z.string().min(1).max(120).optional()
        .describe("One brand, as the brand facet returns it (facets key Merken, values[].apply.brand). Example: douwe-egberts."),
      on_offer: z.boolean().optional()
        .describe("true: the products the shop lists as on offer (its Aanbiedingen filter)."),
      filters: z.array(z.string().min(3).max(120)).max(10).optional()
        .describe("Up to 10 attribute filters as the facets return them (\"Group:Value\", values[].apply.filters), e.g. Dieetvoorkeur:Biologisch or Lactosevrije melk:Ja. Values of one group widen the list; different groups narrow it. Example: [\"Dieetvoorkeur:Biologisch\"]."),
      sort: z.enum(["popularity", "price_asc", "price_desc", "unit_price_asc"]).optional()
        .describe("popularity (default), price_asc, price_desc or unit_price_asc (price per kg / l / piece, low to high): the shop's own four orders."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page (default 1), 24 products a page; total_pages says how deep the list goes."),
    },
    post("category"),
  );

  server.tool(
    "get_jumbo_stores",
    "Jumbo stores within 10 km of a Dutch town or city centre, as Jumbo's city page lists them (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), city, url, center {latitude, longitude}, radius_km, total, count, stores [{position, store_id, name, address {street, house_number, city}, location_type, in_store, home_delivery, collection, hours [{day, closed, opens, closes}] (Dutch local time), holiday_hours [{date, closed, opens, closes, reason}], store_page}], notes. A place Jumbo has no city page for is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      city: z.string().min(2).max(80)
        .describe("A Dutch town or city (e.g. Eindhoven, Den Haag, Utrecht) or a jumbo.com/winkel/<city> link."),
    },
    post("stores"),
  );

  server.tool(
    "get_jumbo_store",
    "One Jumbo store by store id or link (Jumbo Supermarkten online groceries: jumbo.com (the Netherlands, prices in EUR, product text in Dutch). Scavio fetches the public Jumbo page on request.): store, country (nl), currency (EUR), language (nl-NL), store_id, name, address {street, house_number, postal_code, city}, latitude, longitude, phone (the store's published line), location_type, facilities {flowers, liquor_service, pharmacy, self_scan, self_checkout, wifi, parking, pick_up_type, ...}, in_store, home_delivery, collection, hours [{day, closed, opens, closes}] (Dutch local time), holiday_hours [{date, closed, opens, closes, reason}] (dated exceptions such as Kerstavond), store_page, notes. A store id Jumbo does not have is a charged 404. 1 credit a call. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      store_id: z.union([z.string().min(1).max(6), z.number().int().positive()]).optional()
        .describe("A Jumbo store id (stores[].store_id). Example: 4730."),
      url: z.string().min(20).max(400).optional()
        .describe("Or the store's link with its store id (stores[].store_page: https://www.jumbo.com/winkel/<city>/<store>?storeId=<id>)."),
    },
    post("store"),
  );
}
