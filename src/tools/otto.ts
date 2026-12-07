import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/otto.ts: OTTO (otto.de, Germany's large online store and marketplace; Germany only,
// EUR). 1 credit a call; get_otto_product 2. Rules the backend enforces and zod here does not: product takes url,
// product_id or variation_id; reviews takes product_id or url; seller takes seller_id or variation_id; deals needs
// deal or reduced. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike /
// recommended prices and promotions are returned as shown by OTTO; Scavio computes no saving.

export function registerOttoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/otto/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_otto",
    "Search OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. Keywords with OTTO's own sorts and filters: brand, category path, seller, campaign (deal), reduced, a price range in whole euros, and any other facet the filters endpoint lists. Returns country (DE), language (de), currency (EUR), site, sort, filters_applied, rule, page, per_page (120), offset, last_page, total, has_more, next_offset, dominant_category, count, full_detail_count, items [{position, placement (organic, sponsored, similar), detail (full or basic), product_id, variation_id, article_number, name, url; full rows add brand, price, price_is_from, currency, uvp, comparative_price, discount_label, on_sale, unit_price, installments, availability {state, text}, rating {average, count}, deal {deal_id, highlight}, benefit (a conditional campaign tag), colors [{variation_id, name, base_color, hex, selected}], multiple_sizes, key_facts, energy_labels, otto_up, image; sponsored rows add sponsor {advertiser, funder} (company names)}], notes. OTTO serves 120 rows per page in its own order and full detail for the top 18 of them (about 14 organic plus the sponsored rows among them); the other rows carry id, name and link. For full detail on every row, page with offset (next_offset), 1 credit per call. Prices are euros as numbers. uvp is the UVP (recommended retail price) as shown by OTTO, discount_label OTTO's own label (e.g. -6%), comparative_price a second reference price OTTO shows on some deal tiles: all reported as shown, never as a verified saving. Search is OTTO's own relevance search: an EAN or a misspelled term can still match many products. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      query: z.string().min(1).max(200)
        .describe("Search keywords (German works best). Example: kaffeevollautomat."),
      sort: z.enum(["topseller", "preis-aufsteigend", "preis-absteigend", "hoechste-reduzierung", "neuheiten", "bewertung"]).optional()
        .describe("OTTO's own sort: topseller (default), preis-aufsteigend (price low to high), preis-absteigend (price high to low), hoechste-reduzierung (largest reduction as shown), neuheiten (newest), bewertung (rating)."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), 120 rows per page as OTTO pages them (last_page in the answer)."),
      offset: z.number().int().min(0).max(24000).optional()
        .describe("Instead of page: the organic position to start at (0-based). The rows from that position carry full detail (about 14 organic rows plus the sponsored rows OTTO places among them); next_offset in the answer continues from there. Example: 18."),
      brand: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Brand value(s) as the filters endpoint lists them (facet marke, e.g. samsung, de-longhi)."),
      category: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Category path value(s) as the filters endpoint lists them (facet kategorien, e.g. fernseher or kaffeemaschinen>kaffeevollautomaten)."),
      seller: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Seller value(s) as the filters endpoint lists them (facet verkaeufer, e.g. otto, vidaxl-de)."),
      deal: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("OTTO campaign value(s) (e.g. deal-des-tages, deal-der-woche, deal-des-monats, angebote-der-woche, top-deal, topmarken-reduziert, unser-tipp, cashback, black-friday, super-brand-weeks)."),
      reduced: z.boolean().optional()
        .describe("Products OTTO marks as reduced."),
      price_min: z.number().int().min(0).max(1000000).optional()
        .describe("Lowest price in whole euros. Example: 300."),
      price_max: z.number().int().min(1).max(1000000).optional()
        .describe("Highest price in whole euros. Example: 500."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)])).optional()
        .describe("Any other facet: facets[].name of the filters endpoint to value(s) (facets[].values[].value), at most 10 facets, e.g. {\"bildschirmgroesse\": \"55-59-zoll\"}. Example: {\"farbe\": [\"schwarz\"]}."),
    },
    post("search"),
  );

  server.tool(
    "get_otto_filters",
    "The filter panel of an OTTO search or category listing (query, rule or category, plus any filters already chosen) on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. Returns country (DE), language (de), currency (EUR), site, rule, filters_applied, count, facets [{name, title, group, type (checkbox, switch, radio, rating, colorTile, range), values [{value, title, count, selected}] or range {min, max, unit, presets}, use (the parameter that applies it: brand, seller, category, reduced, price_min / price_max, or filters.<name>)}], notes. Value counts are the products OTTO lists for each value under the current selection; marketplace sellers come with their product counts. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      query: z.string().min(1).max(200).optional()
        .describe("Search keywords. One of query, rule, category, deal or reduced is required. Example: fernseher."),
      rule: z.string().min(5).max(1500).optional()
        .describe("A rule from categories[].rule (a category listing)."),
      sort: z.enum(["topseller", "preis-aufsteigend", "preis-absteigend", "hoechste-reduzierung", "neuheiten", "bewertung"]).optional()
        .describe("OTTO's own sort: topseller (default), preis-aufsteigend (price low to high), preis-absteigend (price high to low), hoechste-reduzierung (largest reduction as shown), neuheiten (newest), bewertung (rating)."),
      brand: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Brand value(s) as the filters endpoint lists them (facet marke, e.g. samsung, de-longhi)."),
      category: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Category path value(s) as the filters endpoint lists them (facet kategorien, e.g. fernseher or kaffeemaschinen>kaffeevollautomaten)."),
      seller: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Seller value(s) as the filters endpoint lists them (facet verkaeufer, e.g. otto, vidaxl-de)."),
      deal: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("OTTO campaign value(s) (e.g. deal-des-tages, deal-der-woche, deal-des-monats, angebote-der-woche, top-deal, topmarken-reduziert, unser-tipp, cashback, black-friday, super-brand-weeks)."),
      reduced: z.boolean().optional()
        .describe("Products OTTO marks as reduced."),
      price_min: z.number().int().min(0).max(1000000).optional()
        .describe("Lowest price in whole euros. Example: 300."),
      price_max: z.number().int().min(1).max(1000000).optional()
        .describe("Highest price in whole euros. Example: 500."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)])).optional()
        .describe("Any other facet: facets[].name of the filters endpoint to value(s) (facets[].values[].value), at most 10 facets, e.g. {\"bildschirmgroesse\": \"55-59-zoll\"}. Example: {\"farbe\": [\"schwarz\"]}."),
    },
    post("filters"),
  );

  server.tool(
    "get_otto_category",
    "The products of one OTTO category on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. by rule (categories[].rule) or category path (kaffeemaschinen>kaffeevollautomaten), with keywords, sort, page / offset and the same filters as search. Returns country (DE), language (de), currency (EUR), site, sort, filters_applied, rule, page, per_page (120), offset, last_page, total, has_more, next_offset, dominant_category, count, full_detail_count, items [{position, placement (organic, sponsored, similar), detail (full or basic), product_id, variation_id, article_number, name, url; full rows add brand, price, price_is_from, currency, uvp, comparative_price, discount_label, on_sale, unit_price, installments, availability {state, text}, rating {average, count}, deal {deal_id, highlight}, benefit (a conditional campaign tag), colors [{variation_id, name, base_color, hex, selected}], multiple_sizes, key_facts, energy_labels, otto_up, image; sponsored rows add sponsor {advertiser, funder} (company names)}], notes. OTTO serves 120 rows per page in its own order and full detail for the top 18 of them (about 14 organic plus the sponsored rows among them); the other rows carry id, name and link. For full detail on every row, page with offset (next_offset), 1 credit per call. Prices are euros as numbers. uvp is the UVP (recommended retail price) as shown by OTTO, discount_label OTTO's own label (e.g. -6%), comparative_price a second reference price OTTO shows on some deal tiles: all reported as shown, never as a verified saving. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      rule: z.string().min(5).max(1500).optional()
        .describe("A category's rule (categories[].rule of the categories endpoint). rule or category is required. Example: (und.(ist.sortiment.unterhaltungselektronik).(sind.kategorien.fernseher).(~.(v.1)))."),
      query: z.string().min(1).max(200).optional()
        .describe("Keywords within the category."),
      sort: z.enum(["topseller", "preis-aufsteigend", "preis-absteigend", "hoechste-reduzierung", "neuheiten", "bewertung"]).optional()
        .describe("OTTO's own sort: topseller (default), preis-aufsteigend (price low to high), preis-absteigend (price high to low), hoechste-reduzierung (largest reduction as shown), neuheiten (newest), bewertung (rating)."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), 120 rows per page as OTTO pages them (last_page in the answer)."),
      offset: z.number().int().min(0).max(24000).optional()
        .describe("Instead of page: the organic position to start at (0-based). The rows from that position carry full detail (about 14 organic rows plus the sponsored rows OTTO places among them); next_offset in the answer continues from there. Example: 18."),
      brand: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Brand value(s) as the filters endpoint lists them (facet marke, e.g. samsung, de-longhi)."),
      category: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Category path value(s) as the filters endpoint lists them (facet kategorien, e.g. fernseher or kaffeemaschinen>kaffeevollautomaten)."),
      seller: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Seller value(s) as the filters endpoint lists them (facet verkaeufer, e.g. otto, vidaxl-de)."),
      deal: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("OTTO campaign value(s) (e.g. deal-des-tages, deal-der-woche, deal-des-monats, angebote-der-woche, top-deal, topmarken-reduziert, unser-tipp, cashback, black-friday, super-brand-weeks)."),
      reduced: z.boolean().optional()
        .describe("Products OTTO marks as reduced."),
      price_min: z.number().int().min(0).max(1000000).optional()
        .describe("Lowest price in whole euros. Example: 300."),
      price_max: z.number().int().min(1).max(1000000).optional()
        .describe("Highest price in whole euros. Example: 500."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)])).optional()
        .describe("Any other facet: facets[].name of the filters endpoint to value(s) (facets[].values[].value), at most 10 facets, e.g. {\"bildschirmgroesse\": \"55-59-zoll\"}. Example: {\"farbe\": [\"schwarz\"]}."),
    },
    post("category"),
  );

  server.tool(
    "get_otto_categories",
    "OTTO's category menu on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. Without menu_path: the top-level menu; with an entry's menu_path: that entry one level down. Returns country (DE), language (de), currency (EUR), site, level, menu_path, title, rule, url, count, categories [{title, has_children, menu_path, rule, url}], notes. Send an entry's rule to category (products) or filters (facets). 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      menu_path: z.string().min(5).max(3000).optional()
        .describe("categories[].menu_path of an earlier answer: opens that entry one level down. Without it: the top-level menu."),
    },
    post("categories"),
  );

  server.tool(
    "get_otto_deals",
    "Products in an OTTO campaign (deal: deal-des-tages, deal-der-woche, deal-des-monats, angebote-der-woche, top-deal, topmarken-reduziert, unser-tipp, cashback, black-friday, super-brand-weeks) and / or every product OTTO marks as reduced, on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. with keywords, sort (hoechste-reduzierung: largest reduction as shown), page / offset and the same filters as search. Returns country (DE), language (de), currency (EUR), site, sort, filters_applied, rule, page, per_page (120), offset, last_page, total, has_more, next_offset, dominant_category, count, full_detail_count, items [{position, placement (organic, sponsored, similar), detail (full or basic), product_id, variation_id, article_number, name, url; full rows add brand, price, price_is_from, currency, uvp, comparative_price, discount_label, on_sale, unit_price, installments, availability {state, text}, rating {average, count}, deal {deal_id, highlight}, benefit (a conditional campaign tag), colors [{variation_id, name, base_color, hex, selected}], multiple_sizes, key_facts, energy_labels, otto_up, image; sponsored rows add sponsor {advertiser, funder} (company names)}], notes. Full rows carry deal {deal_id, highlight} (e.g. nur bis Dienstag). OTTO serves 120 rows per page in its own order and full detail for the top 18 of them (about 14 organic plus the sponsored rows among them); the other rows carry id, name and link. For full detail on every row, page with offset (next_offset), 1 credit per call. Prices are euros as numbers. uvp is the UVP (recommended retail price) as shown by OTTO, discount_label OTTO's own label (e.g. -6%), comparative_price a second reference price OTTO shows on some deal tiles: all reported as shown, never as a verified saving. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords within the deals."),
      sort: z.enum(["topseller", "preis-aufsteigend", "preis-absteigend", "hoechste-reduzierung", "neuheiten", "bewertung"]).optional()
        .describe("OTTO's own sort: topseller (default), preis-aufsteigend (price low to high), preis-absteigend (price high to low), hoechste-reduzierung (largest reduction as shown), neuheiten (newest), bewertung (rating)."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), 120 rows per page as OTTO pages them (last_page in the answer)."),
      offset: z.number().int().min(0).max(24000).optional()
        .describe("Instead of page: the organic position to start at (0-based). The rows from that position carry full detail (about 14 organic rows plus the sponsored rows OTTO places among them); next_offset in the answer continues from there. Example: 18."),
      brand: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Brand value(s) as the filters endpoint lists them (facet marke, e.g. samsung, de-longhi)."),
      category: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Category path value(s) as the filters endpoint lists them (facet kategorien, e.g. fernseher or kaffeemaschinen>kaffeevollautomaten)."),
      seller: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("Seller value(s) as the filters endpoint lists them (facet verkaeufer, e.g. otto, vidaxl-de)."),
      deal: z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)]).optional()
        .describe("OTTO campaign value(s): deal-des-tages, deal-der-woche, deal-des-monats, angebote-der-woche, top-deal, topmarken-reduziert, unser-tipp, cashback, black-friday, super-brand-weeks. deal or reduced is required."),
      reduced: z.boolean().optional()
        .describe("Products OTTO marks as reduced."),
      price_min: z.number().int().min(0).max(1000000).optional()
        .describe("Lowest price in whole euros. Example: 300."),
      price_max: z.number().int().min(1).max(1000000).optional()
        .describe("Highest price in whole euros. Example: 500."),
      filters: z.record(z.string(), z.union([z.string().min(1).max(80), z.array(z.string().min(1).max(80)).min(1).max(10)])).optional()
        .describe("Any other facet: facets[].name of the filters endpoint to value(s) (facets[].values[].value), at most 10 facets, e.g. {\"bildschirmgroesse\": \"55-59-zoll\"}. Example: {\"farbe\": [\"schwarz\"]}."),
    },
    post("deals"),
  );

  server.tool(
    "get_otto_product",
    "One OTTO product (one variation) on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. by link or product_id, optionally variation_id. Returns country (DE), language (de), currency (EUR), site, product_id_requested, variation_id_requested, product_id, page_product_id, reviews_id (the input of get_otto_reviews), variation_id, ean, article_number, name, brand, breadcrumbs, price, currency, uvp and uvp_text (as shown by OTTO), deal_id, benefit_prices [{price, benefit_id, name, type, value, unit, members_only, app_only, active_until, conditional: true}] (a voucher or campaign price that applies under its condition, not the price), sold_out, availability, condition, delivery {text, min_days, max_days}, shipping {text, cost, free_shipping_note, methods [{method, cost, handling_days, transit_days}]}, returns {days, free, country}, add_ons [{name, price, description, provider}] (warranty and service options), seller {id, name, is_otto} (OTTO or the marketplace seller's business name), rating {average, count (the values on the product page), structured_data_average, structured_data_count (the page's rounded structured data)}, energy_labels [{class, color, component, scale, label_image, datasheet}], specs [{group, name, value}], dimensions [{type, values [{value, selected, enabled}]}], variations [{variation_id, label, size, url}] (every variation; another variation's price and availability come from this endpoint with its variation_id), images, url, notes. A delisted product is a charged 404. Not available: an exact EAN lookup, price history, Q&A. 2 credits. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      url: z.string().min(10).max(800).optional()
        .describe("An otto.de product link (its variationId is used when present). url or product_id is required. Example: https://www.otto.de/p/samsung-gu55u7099hu-led-fernseher-138-cm-55-zoll-4k-ultra-hd-smart-tv-purcolor-hdr-10plus-ots-lite-fuer-3d-sound-gaming-hub-ai-companion-2094820830/."),
      product_id: z.string().min(6).max(16).optional()
        .describe("items[].product_id of a listing answer (e.g. 2094820830 or C1701057556)."),
      variation_id: z.string().min(6).max(16).optional()
        .describe("One variation (colour / size): items[].variation_id or variations[].variation_id of a product answer. Example: 2094820832."),
    },
    post("product"),
  );

  server.tool(
    "get_otto_reviews",
    "Customer reviews of one OTTO product on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. by product_id or link, 30 per page, sorted (default, newest, most_helpful, highest_rating, lowest_rating) and filtered by stars. Returns country (DE), language (de), currency (EUR), site, product_id, product {brand, name, subtitle, url}, rating {average, count}, recommend_percent, histogram (reviews per star), pages_by_filter, sort, stars, page, per_page, total_pages, has_more, count, reviews [{review_id, product_id, rating, title, text, date, age_days, verified_purchase, helpful_votes, total_votes, variant, seller, has_images}], notes. Reviewer names and towns are never returned (the review date is). 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      product_id: z.string().min(6).max(16).optional()
        .describe("items[].product_id of a listing answer or product_id of a product answer. product_id or url is required. Example: C1701057556."),
      url: z.string().min(10).max(800).optional()
        .describe("An otto.de product link instead of product_id."),
      sort: z.enum(["default", "newest", "most_helpful", "highest_rating", "lowest_rating"]).optional()
        .describe("default (OTTO's own order), newest, most_helpful, highest_rating, lowest_rating."),
      stars: z.number().int().min(1).max(5).optional()
        .describe("Reviews with this many stars."),
      page: z.number().int().min(1).max(1000).optional()
        .describe("Page, 30 reviews per page (total_pages in the answer). Example: 1."),
    },
    post("reviews"),
  );

  server.tool(
    "get_otto_suggestions",
    "The search box suggestions on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request, for typed text. Returns country (DE), language (de), currency (EUR), site, query, count, suggestions [{position, term, type, url}]. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      query: z.string().min(1).max(100)
        .describe("What a visitor has typed in the search box. Example: waschm."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_otto_seller",
    "An OTTO marketplace seller (or OTTO itself, id 1000000) on OTTO (otto.de, Germany; prices in EUR, content in German). Scavio fetches the public page on request. by seller_id or by a variation_id it sells. Returns country (DE), language (de), currency (EUR), site, seller_id, name, legal_name, is_otto, seller_country (ISO 3166 alpha-3 as the seller page writes it), vat_id, registry, weee_number, shipping_methods [{tier, method, cost, cost_text, carrier}], returns {days, free}, coupons_redeemable, url, notes. OTTO shows no seller rating. Representatives' names, phone numbers, emails and street addresses are never returned. An unknown seller is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      seller_id: z.string().min(4).max(9).optional()
        .describe("seller.id of a product answer. seller_id or variation_id is required. Example: 1138073."),
      variation_id: z.string().min(6).max(16).optional()
        .describe("A variation id: its seller (two page reads, still 1 credit). Example: S42GJS6ALQU9."),
    },
    post("seller"),
  );
}
