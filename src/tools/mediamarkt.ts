import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/mediamarkt.ts: MediaMarkt (10 countries: de at nl be ch it es pl hu tr; MediaWorld
// in Italy; Saturn in Germany via site). 1 credit a call; country es 2. Rules the backend enforces and zod here does
// not: category takes category_id or url and refuses filters (filters work on search and deals only); product takes
// product_id or url. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike
// / recommended prices and promotions are returned as shown by MediaMarkt; Scavio computes no saving.

export function registerMediamarktTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/mediamarkt/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_mediamarkt",
    "Search products on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request., with sort (relevance, price_asc, price_desc, rating, top_sellers, newest) and page. Filters: brand, seller (mediamarkt or marketplace), campaign, refurbished, price_min / price_max (market currency) and filters (facets[].values[].filter). A filter value containing a space cannot be applied and is refused with a 400. Returns country, language, site, storefront, host, currency, query, redirect, total, page, per_page (12), page_count, max_page (the storefront serves at most 30 pages), has_more, count, sort_applied, filters_applied, filters_not_applied, items [{position, id (the input of get_mediamarkt_product), name, brand, ean, price {amount, currency, strike_price {amount, type, label, description, shown_struck} (the reference price as shown by the retailer, e.g. RRP labelled UVP in Germany), shown_discount, promo_price, member_price, shipping_cost, vat_rate, installment}, marketplace, seller {id, name, rating} (partner seller's business name), online_status, buyable, delivery {status, earliest, latest}, pickup {status}, energy {efficiency_class, label_url, datasheet_url}, refurbished_offer, rating {average, count}, highlights [{name, value}], categories [{category_id, name}], image, url}], facets [{name, field, style, values [{label, count, selected, category_id, filter (the input of filters), applicable}], min, max}], sorts, notes. An exact-match query the storefront sends to a category, brand or curated page returns redirect {type, path, url, category_id}: a category or brand listing is returned as the storefront shows it (its first page, without the requested sort / page / filters); a curated page returns no items (use category). 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(120)
        .describe("Keywords. Example: iphone 16."),
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "top_sellers", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, rating, top_sellers or newest."),
      page: z.number().int().min(1).max(30).optional()
        .describe("Page (1-30), 12 per page."),
      brand: z.string().min(1).max(80).optional()
        .describe("Brand filter (facets[].values[].label of the brand facet, e.g. APPLE). A brand with a space cannot be applied."),
      seller: z.enum(["mediamarkt", "marketplace"]).optional()
        .describe("mediamarkt: sold by the store itself; marketplace: partner sellers (refused where the storefront's value has a space: nl, be, ch, it, hu, tr)."),
      campaign: z.string().min(1).max(120).optional()
        .describe("A campaign filter value (facets[].values[] of field wsvCampaign, e.g. Coupon)."),
      refurbished: z.boolean().optional()
        .describe("true: refurbished products only; false: new only (where the storefront shows the filter)."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Lowest price in the market currency. Example: 500."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Highest price in the market currency. Example: 800."),
      filters: z.array(z.string().min(3).max(160)).max(10).optional()
        .describe("Site filters as returned in facets[].values[].filter (field:value), at most 10. Example: [\"marketplace:MediaMarkt\"]."),
    },
    post("search"),
  );

  server.tool(
    "get_mediamarkt_category",
    "A category's product listing on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request. by category_id or link, with sort and page. Returns country, language, site, storefront, host, currency, category {category_id, name, url}, total, page, per_page (12), page_count, max_page (the storefront serves at most 30 pages), has_more, count, sort_applied, filters_applied, filters_not_applied, items [{position, id (the input of get_mediamarkt_product), name, brand, ean, price {amount, currency, strike_price {amount, type, label, description, shown_struck} (the reference price as shown by the retailer, e.g. RRP labelled UVP in Germany), shown_discount, promo_price, member_price, shipping_cost, vat_rate, installment}, marketplace, seller {id, name, rating} (partner seller's business name), online_status, buyable, delivery {status, earliest, latest}, pickup {status}, energy {efficiency_class, label_url, datasheet_url}, refurbished_offer, rating {average, count}, highlights [{name, value}], categories [{category_id, name}], image, url}], facets [{name, field, style, values [{label, count, selected, category_id, filter (the input of filters), applicable}], min, max}], sorts, notes. Facets with style tree list the subcategories. The storefront does not apply filters to a category page on request: for a filtered listing use search with filters (a category facet value such as category:CAT_DE_MM_3 is a search filter). 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category_id: z.union([z.string().min(1).max(20), z.number().int().positive()]).optional()
        .describe("A category id (categories[].category_id, a facet's category_id, or a product's categories[].category_id). Example: 3."),
      url: z.string().min(1).max(600).optional()
        .describe("A category link of the storefront instead of category_id (one page read; the link decides the market)."),
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "top_sellers", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, rating, top_sellers or newest."),
      page: z.number().int().min(1).max(30).optional()
        .describe("Page (1-30), 12 per page."),
    },
    post("category"),
  );

  server.tool(
    "get_mediamarkt_categories",
    "The storefront's category navigation on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request. Returns country, language, site, storefront, host, currency, count, link_count, category_count, categories [{name, kind (category, campaign, brand, specials, promo_list, other), category_id, url, children [{name, kind, category_id, heading, url}]}], notes. category_id is the input of get_mediamarkt_category; a campaign link's slug is the input of get_mediamarkt_deals campaign_page. 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
    },
    post("categories"),
  );

  server.tool(
    "get_mediamarkt_product",
    "One product on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request. by product_id or link: country, language, site, storefront, host, currency, id_requested, id, id_matches, name, brand, ean, model, manufacturer_part_number, product_type, categories, price {amount, currency, strike_price {amount, type, label, description, shown_struck} (the reference price as shown by the retailer, e.g. RRP labelled UVP in Germany), shown_discount, promo_price, member_price, shipping_cost, vat_rate, installment}, marketplace, seller, online_status, buyable, delivery, pickup (overall status only), energy {efficiency_class, label_url, datasheet_url}, refurbished_offer, offers [{offer_id, price, condition (NEW, EXCELLENT, VERY_GOOD, GOOD), seller {id, name, rating, review_count}, delivery_cost, delivery_earliest, delivery_latest, best_offer}] (marketplace and refurbished offers the page shows), other_chain {chain, price, url} (Germany: the same product at Saturn / MediaMarkt), description_snippet, highlights, specs [{group, items [{name, value, unit}]}] (incl. EU energy label data), documents [{type, title, url}], manufacturer_legal_name, variants, accessory_ids, successor_ids, predecessor_ids, images, rating {average, count}, rating_distribution {1-5}, reviews_total, reviews (the first 10: rating, title, text, pros, cons, date, verified_purchaser, syndicated, source_site, locale, photos; never reviewer names), url, notes. Reviews past the first 10, price history and stock per store are not available. 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      product_id: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("A product id (items[].id). Example: 2919001."),
      url: z.string().min(1).max(600).optional()
        .describe("A product link of the storefront instead of product_id (the link decides the market)."),
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
    },
    post("product"),
  );

  server.tool(
    "get_mediamarkt_deals",
    "Offers on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request.. Without campaign: a campaign page (campaign_page, default the storefront's main offers page): country, language, site, storefront, host, currency, mode campaign_page, campaign_page, title, count, item_count, collections [{title, total, count, url, campaign_page, items [{position, id (the input of get_mediamarkt_product), name, brand, ean, price {amount, currency, strike_price {amount, type, label, description, shown_struck} (the reference price as shown by the retailer, e.g. RRP labelled UVP in Germany), shown_discount, promo_price, member_price, shipping_cost, vat_rate, installment}, marketplace, seller {id, name, rating} (partner seller's business name), online_status, buyable, delivery {status, earliest, latest}, pickup {status}, energy {efficiency_class, label_url, datasheet_url}, refurbished_offer, rating {average, count}, highlights [{name, value}], categories [{category_id, name}], image, url}]}] (the products each collection loads first, up to 6), promotions [{title, text, labels, kind, campaign_page, category_id, url}] (the page's promotion tiles; some offers pages carry tiles only), campaign_pages [{name, campaign_page, url}], notes. Belgium links no main offers page: pass campaign_page there. With campaign (a campaign filter value) and a query: that search's campaign products (mode campaign_filter, same answer as search). Strike prices are as shown by MediaMarkt / Saturn / MediaWorld, not a verified saving. 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
      campaign_page: z.string().min(1).max(300).optional()
        .describe("A campaign page slug (campaign_pages[].campaign_page, collections[].campaign_page) or its link. Default: the storefront's main offers page. Example: angebote-aktionen."),
      campaign: z.string().min(1).max(120).optional()
        .describe("A campaign filter value (field wsvCampaign of a listing's facets), with query: that search's campaign products. Example: Coupon."),
      query: z.string().min(1).max(120).optional()
        .describe("With campaign: the search to filter."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "top_sellers", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, rating, top_sellers or newest."),
      page: z.number().int().min(1).max(30).optional()
        .describe("Page (1-30), 12 per page."),
      brand: z.string().min(1).max(80).optional()
        .describe("Brand filter (facets[].values[].label of the brand facet, e.g. APPLE). A brand with a space cannot be applied."),
      seller: z.enum(["mediamarkt", "marketplace"]).optional()
        .describe("mediamarkt: sold by the store itself; marketplace: partner sellers (refused where the storefront's value has a space: nl, be, ch, it, hu, tr)."),
      refurbished: z.boolean().optional()
        .describe("true: refurbished products only; false: new only (where the storefront shows the filter)."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Lowest price in the market currency. Example: 500."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Highest price in the market currency. Example: 800."),
      filters: z.array(z.string().min(3).max(160)).max(10).optional()
        .describe("Site filters as returned in facets[].values[].filter (field:value), at most 10. Example: [\"marketplace:MediaMarkt\"]."),
    },
    post("deals"),
  );

  server.tool(
    "get_mediamarkt_brand",
    "A brand's products on MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request.. With query: that search filtered by the brand (mode brand_filter, same answer as search, with sort, page and the other filters). Without: the brand's own page (brand_page, default its main page; mode brand_page): country, language, site, storefront, host, currency, brand, brand_page, title, sub_pages [{name, brand_page, url}], and its product listing when the page has one (first page). 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      brand: z.string().min(1).max(80)
        .describe("The brand (as the brand facet writes it, e.g. BOSCH)."),
      query: z.string().min(1).max(120).optional()
        .describe("Filter this search by the brand (a category facet value in filters narrows it to a category). Example: waschmaschine."),
      brand_page: z.string().min(1).max(300).optional()
        .describe("Without query: a brand page path (sub_pages[].brand_page). Default: the brand's main page. Example: samsung/smartphones."),
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "top_sellers", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, rating, top_sellers or newest."),
      page: z.number().int().min(1).max(30).optional()
        .describe("Page (1-30), 12 per page."),
      seller: z.enum(["mediamarkt", "marketplace"]).optional()
        .describe("mediamarkt: sold by the store itself; marketplace: partner sellers (refused where the storefront's value has a space: nl, be, ch, it, hu, tr)."),
      campaign: z.string().min(1).max(120).optional()
        .describe("A campaign filter value (facets[].values[] of field wsvCampaign, e.g. Coupon)."),
      refurbished: z.boolean().optional()
        .describe("true: refurbished products only; false: new only (where the storefront shows the filter)."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Lowest price in the market currency. Example: 500."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(14)]).optional()
        .describe("Highest price in the market currency. Example: 800."),
      filters: z.array(z.string().min(3).max(160)).max(10).optional()
        .describe("Site filters as returned in facets[].values[].filter (field:value), at most 10. Example: [\"marketplace:MediaMarkt\"]."),
    },
    post("brand"),
  );

  server.tool(
    "get_mediamarkt_stores",
    "The store directory of MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request. Returns country, language, site, storefront, host, currency, count, region_count, regions [{region, count}], stores [{store (the input of get_mediamarkt_store), name, region, url}], notes. 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
    },
    post("stores"),
  );

  server.tool(
    "get_mediamarkt_store",
    "One store of MediaMarkt (Germany, Austria, Netherlands, Belgium nl/fr, Switzerland de/fr/it, Spain, Poland, Hungary, Turkey), MediaWorld (Italy, country it) and Saturn (Germany, site saturn), chosen with country, language and site; prices in the storefront's currency (EUR, CHF, PLN, HUF, TRY). Scavio fetches the public page on request. by its link name or link: country, language, site, storefront, host, currency, store_requested, id, store, name, short_name, state, region, address {name, street, house_number, zip, city, state, country}, location {lat, lng}, phone, timezone, utc_offset_minutes, hours [{day, open, close}], holiday_closures [{date, day, open, close, closed_all_day, description}], special_hours, legal_entity {company_name, vat_id, trade_register {court, number}}, url, notes. The store's email and the legal entity's managing directors are not returned. Stock per store is not available. 1 credit; Spain (country es) 2. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      store: z.string().min(1).max(120).optional()
        .describe("A store's link name (stores[].store). Example: jena-city."),
      url: z.string().min(1).max(600).optional()
        .describe("A store link of the storefront instead of store."),
      country: z.enum(["de", "at", "nl", "be", "ch", "it", "es", "pl", "hu", "tr"]).optional()
        .describe("de (default; Germany), at, nl, be, ch, it (MediaWorld), es, pl, hu or tr."),
      language: z.enum(["de", "fr", "it", "nl"]).optional()
        .describe("Belgium: nl (default) or fr. Switzerland: de (default), fr or it. Leave out elsewhere."),
      site: z.enum(["mediamarkt", "saturn"]).optional()
        .describe("mediamarkt (default) or saturn (Saturn, Germany only: same product ids, its own prices and reviews)."),
    },
    post("store"),
  );
}
