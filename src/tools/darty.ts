import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/darty.ts: Darty (darty.com, the French electronics and appliance retailer; France
// only, EUR). 1 credit a call; get_darty_offers 2. Rules the backend enforces and zod here does not: product takes
// codic or url (one of them); offers, reviews and store-stock take codic; store-stock needs zip_code. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike / recommended prices and
// promotions are returned as shown by Darty; Scavio computes no saving.

export function registerDartyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/darty/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_darty",
    "Search Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request. query, sort (relevance, price_asc, price_desc, rating, newest), page, filters (facet values from a previous answer). Returns store, country, currency, language, query, sort, filters, title, page, page_size (30), total, total_pages, has_more, count, items [{position, codic (the input of get_darty_product, offers, reviews and store-stock), title, family, url, image, seller, sold_by_darty, seller_origin, condition, price, currency, strike_price (the struck-through price as shown by Darty), strike_price_label (verbatim, e.g. Prix le plus bas sur 30j), strike_price_note (Darty's explanation, verbatim), promo_badge {label, discount} (as shown, e.g. Bon Plan 17%), rating, review_count, energy_class, labels (e.g. Choix technicien), delivery {promise, price_text, install}, commercial_offers, all_offers_from (the lowest offer on the offers page, as shown)}], facets [{id, name, values [{name, url, filter, selected}]}] (send a value's filter back as filters), notes. A search with no match answers 200 with count 0. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(100)
        .describe("Search text, as typed in the site's search box. Example: lave linge."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "newest"]).optional()
        .describe("relevance (default, the site's own order), price_asc, price_desc, rating or newest."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (default 1), 30 products a page; total_pages says how deep the list goes."),
      filters: z.record(z.string(), z.union([z.string(), z.number()])).optional()
        .describe("Filters from a previous answer's facets[].values[].filter (e.g. {\"cat\": \"29052\"}, {\"m\": \"SAMSU\"}, {\"avis\": \"400\"}). Keys: cat, univ, m, c, cfid, avis, state, flag, prix_barre."),
    },
    post("search"),
  );

  server.tool(
    "get_darty_category",
    "One Darty category's products by category link, with sort and paging (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, url, sort, title, page, page_size (30), total, total_pages, has_more, count, items [{position, codic (the input of get_darty_product, offers, reviews and store-stock), title, family, url, image, seller, sold_by_darty, seller_origin, condition, price, currency, strike_price (the struck-through price as shown by Darty), strike_price_label (verbatim, e.g. Prix le plus bas sur 30j), strike_price_note (Darty's explanation, verbatim), promo_badge {label, discount} (as shown, e.g. Bon Plan 17%), rating, review_count, energy_class, labels (e.g. Choix technicien), delivery {promise, price_text, install}, commercial_offers, all_offers_from (the lowest offer on the offers page, as shown)}], breadcrumbs [{position, name, url}], subcategories [{name, url}], facets [{id, name, values [{name, url, filter, selected}]}] (a value's url is itself a category input), notes. A link the site does not have is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      url: z.string().min(10).max(600)
        .describe("A Darty category link (…/index.html), one of its facet or brand pages (filtre__…, marque__…), or a link from facets / sort_options (https://www.darty.com/nav/extra/list?cat=…). Example: https://www.darty.com/nav/achat/gros_electromenager/lave-linge/lave_linge_hublot/index.html."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "newest"]).optional()
        .describe("relevance (default, the site's own order), price_asc, price_desc, rating or newest."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (default 1), 30 products a page; total_pages says how deep the list goes."),
    },
    post("category"),
  );

  server.tool(
    "get_darty_categories",
    "Darty's categories (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): with no url, the site plan: groups [{name, links [{name, url}]}]; with a category url: title, total_products, breadcrumbs, subcategories [{name, url}]. Every link is an input of category. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      url: z.string().min(10).max(600).optional()
        .describe("A Darty category link to list its subcategories; leave out for Darty's site plan (groups of category links)."),
    },
    post("categories"),
  );

  server.tool(
    "get_darty_deals",
    "A Darty category's Bons Plans page (products with a promotion running), by category link, with sort and paging (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, url, category_url, sort, title, page, page_size (30), total, total_pages, has_more, count, items [{position, codic (the input of get_darty_product, offers, reviews and store-stock), title, family, url, image, seller, sold_by_darty, seller_origin, condition, price, currency, strike_price (the struck-through price as shown by Darty), strike_price_label (verbatim, e.g. Prix le plus bas sur 30j), strike_price_note (Darty's explanation, verbatim), promo_badge {label, discount} (as shown, e.g. Bon Plan 17%), rating, review_count, energy_class, labels (e.g. Choix technicien), delivery {promise, price_text, install}, commercial_offers, all_offers_from (the lowest offer on the offers page, as shown)}], breadcrumbs, subcategories, facets [{id, name, values [{name, url, filter, selected}]}], notes. A category without a Bons Plans page is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      url: z.string().min(10).max(600)
        .describe("A Darty category link (…/index.html): deals reads that category's Bons Plans page. Example: https://www.darty.com/nav/achat/gros_electromenager/lave-linge/lave_linge_hublot/index.html."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "rating", "newest"]).optional()
        .describe("relevance (default, the site's own order), price_asc, price_desc, rating or newest."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (default 1), 30 products a page; total_pages says how deep the list goes."),
    },
    post("deals"),
  );

  server.tool(
    "get_darty_product",
    "One Darty product in full, by codic or link (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, codic_requested, codic, ean, title, model, brand, family, condition, url, price, currency, strike_price (the struck-through price as shown by Darty), strike_price_label (verbatim, e.g. Prix le plus bas sur 30j), strike_price_note (Darty's explanation, verbatim), promo_badge {label, discount} (as shown, e.g. Bon Plan 17%), amount_saved_text, eco_part, eco_part_text (eco-participation included), private_copy_levy, private_copy_levy_text, availability, stock_text, seller, sold_by_darty, seller_rating, seller_origin, ships_from, rating, review_count, energy_class, durability_index, repairability_index, labels, highlights, delivery {promise, options [{type, date, price_text}]}, click_and_collect {store, pickup_text, one_hour_pickup}, other_offer {label (e.g. Reconditionné), price, condition, saving_text, url}, all_offers {from_price, url}, commercial_offers, specs [{name, value}], breadcrumbs, images, offers_url, notes. A codic the site does not have is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      codic: z.union([z.string().min(5).max(14), z.number().int().positive()]).optional()
        .describe("A Darty product code (items[].codic): digits for Darty's own range (e.g. 7460252), MC + digits for a marketplace listing."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a darty.com product link (https://www.darty.com/nav/achat/…/<product>.html)."),
    },
    post("product"),
  );

  server.tool(
    "get_darty_offers",
    "Every offer on a Darty product's offers page (Darty and marketplace sellers; new, refurbished and used), by codic, with sort (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, codic, sort, title, family, url, product_url, counts {all, new, refurbished, used}, count, offers [{position, seller, seller_id, sold_by_darty, seller_rating, seller_origin, condition, condition_group (new, refurbished or used), description, price, currency, strike_price (the struck-through price as shown by Darty), strike_price_label (verbatim, e.g. Prix le plus bas sur 30j), strike_price_note (Darty's explanation, verbatim), promo_badge {label, discount} (as shown, e.g. Bon Plan 17%), eco_part_text, shipped_by, services, delivery {promise, price_text}, click_and_collect {store, pickup_text}, offer_id, offer_codic, url}], notes. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      codic: z.union([z.string().min(5).max(14), z.number().int().positive()])
        .describe("A Darty product code (items[].codic): digits for Darty's own range (e.g. 7460252), MC + digits for a marketplace listing."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "seller_rating", "delivery"]).optional()
        .describe("relevance (default, the site's own ranking), price_asc, price_desc, seller_rating or delivery."),
    },
    post("offers"),
  );

  server.tool(
    "get_darty_reviews",
    "A Darty product's customer reviews, by codic: after_purchase (Avis après achat, default) or long_term (Avis longue durée), with sort and paging, 20 a page (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, codic, type, sort, page, page_size, kind, rating, total, total_pages, has_more, recommend_percent, criteria [{name, score}], count, reviews [{rating, title, text, date, date_text, purchase_date, purchase_channel, mastery_level, pros, cons}], notes. Reviewer first names and postcodes are not returned. A product with no review of that type answers 200 with count 0. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      codic: z.union([z.string().min(5).max(14), z.number().int().positive()])
        .describe("A Darty product code (items[].codic): digits for Darty's own range (e.g. 7460252), MC + digits for a marketplace listing."),
      type: z.enum(["after_purchase", "long_term"]).optional()
        .describe("after_purchase (default): Avis après achat. long_term: Avis longue durée (reviews posted after months of use)."),
      sort: z.enum(["newest", "oldest", "rating_desc", "rating_asc"]).optional()
        .describe("newest (default), oldest, rating_desc or rating_asc."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (default 1), 20 reviews a page."),
    },
    post("reviews"),
  );

  server.tool(
    "get_darty_store_stock",
    "Click and collect for one Darty product near a French postcode, per store (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, codic, zip_code, count, stores [{position, store_code, name, address, distance_text, distance_km, pickup_text (as shown, e.g. Retrait en 1h or Retrait le 08/12/2026 dès 14:00), one_hour_pickup (in that store's stock), pickup_date, pickup_time, model_on_display (Modèle visible en magasin), display_text}], more_stores_on_site, product_url, notes. Nothing is reserved. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      codic: z.union([z.string().min(5).max(14), z.number().int().positive()])
        .describe("A Darty product code (items[].codic): digits for Darty's own range (e.g. 7460252), MC + digits for a marketplace listing."),
      zip_code: z.union([z.string().min(4).max(5), z.number().int()])
        .describe("A French postcode (5 digits). Example: 75001."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_darty_store",
    "One Darty store by store code (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, store_code, name, address, phone (the line Darty publishes for the store), phone_text, store_page, open_now_text, hours [{day, hours, closed}], special_hours [{day, date, hours, closed}], transit, notes. A code the site does not have is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      store_code: z.union([z.string().min(3).max(8), z.number().int().positive()])
        .describe("A Darty store code (store-stock stores[].store_code). Example: 907037."),
    },
    post("store"),
  );

  server.tool(
    "get_darty_stores",
    "Darty's store directory by region, department or city (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, area, url, title, page, page_size, total, has_more, count, stores [{position, directory_id, name, address {street, postal_code, city, country_code}, latitude, longitude, phone, hours [{day, open, close}], status_text, store_page}], regions, departments, cities, top_cities [{name, region or city, url}], notes. With no input: the regions and main cities. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      region: z.string().min(2).max(120).optional()
        .describe("A region slug (regions[].region), optionally with a department: auvergne-rhone-alpes/rhone."),
      city: z.string().min(2).max(120).optional()
        .describe("A city slug (cities[].city or top_cities[].city, e.g. lyon)."),
      url: z.string().min(20).max(300).optional()
        .describe("Or a magasin.darty.com directory link."),
      page: z.number().int().min(1).max(20).optional()
        .describe("Page of a region or department (50 stores a page)."),
    },
    post("stores"),
  );

  server.tool(
    "get_darty_suggestions",
    "Darty's search box suggestions for the start of a search (Darty (darty.com, France, prices in EUR). Scavio fetches the public Darty page on request.): store, country, currency, language, query, count, terms (suggested searches), products_count, products [{position, codic, title, family, url, image, price, currency, strike_price, strike_price_label, strike_price_note}], notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(2).max(100)
        .describe("The start of a search, as typed. Example: dyson."),
    },
    post("suggestions"),
  );
}
