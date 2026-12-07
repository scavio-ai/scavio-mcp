import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/fnac.ts: Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es,
// fnac.ch in CHF; chosen with site). 1 credit a call; get_fnac_reviews 2. Rules the backend enforces and zod here does
// not: product, offers, reviews and store-stock take prid or url; store-stock and stores take latitude + longitude or
// postcode. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike /
// recommended prices and promotions are returned as shown by Fnac; Scavio computes no saving.

export function registerFnacTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/fnac/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_fnac",
    "Search products on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. with the storefront's sort options, facet filters and paging. Returns site, host, country, language, currency, query, kind (listing), title, sort, filters_requested, filters_applied [{facet_id, name, values, labels}], page, per_page, total, total_pages, has_more, count, items [{position, prid (the input of get_fnac_product, offers, reviews, store-stock), catalog, title, url, image, family, brand, price, currency, strike_price, discount_text, member_offer_text, store_pickup_price {price, label} (books: the in-store pickup price as shown), condition (new, like-new, very-good, good, acceptable), seller {name (returned for Fnac and professional sellers), type (fnac, professional, other), fulfilled_by_fnac}, availability_online, availability_store, delivery_text, rating, review_count, labo_fnac_score, energy_class, promotions [{code, text}], marketplace_offers [{label, count, min_price, condition}], key_specs [{label, value}]}], facets [{name, values [{filter (the input of filters), label, count, selected, available}]}], breadcrumbs [{id, name}], notes. 20 a page. When the site answers a search with a hub page, kind is hub (see category); with one product page, kind is product and product holds it (see product). Search box suggestions are not offered. Prices are the public prices shown to a visitor who is not logged in; strike_price is the crossed-out price as shown by Fnac; member (adherent / Fnac+) offers are the text shown, never a computed price. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(200)
        .describe("Search text (the storefront's language works best). Example: iphone 15."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_sellers", "rating"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_sellers or rating: the storefront's own sort options."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet values to apply, as facets[].values[].filter lists them (e.g. \"21!16181\" or \"Apple!attributes.brand__Marque\"), at most 10. Example: [\"21!16181\"]."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (1-100), 20 products a page; total_pages says how deep the list goes."),
    },
    post("search"),
  );

  server.tool(
    "get_fnac_category",
    "A category's product list on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. Returns a product family (f...), a listing (nsh...) or a hub (shi...), by id or link, with sort, facet filters and paging on lists. Returns site, host, country, language, currency, category, url, kind (listing), title, sort, filters_requested, filters_applied [{facet_id, name, values, labels}], page, per_page, total, total_pages, has_more, count, items [{position, prid (the input of get_fnac_product, offers, reviews, store-stock), catalog, title, url, image, family, brand, price, currency, strike_price, discount_text, member_offer_text, store_pickup_price {price, label} (books: the in-store pickup price as shown), condition (new, like-new, very-good, good, acceptable), seller {name (returned for Fnac and professional sellers), type (fnac, professional, other), fulfilled_by_fnac}, availability_online, availability_store, delivery_text, rating, review_count, labo_fnac_score, energy_class, promotions [{code, text}], marketplace_offers [{label, count, min_price, condition}], key_specs [{label, value}]}], facets [{name, values [{filter (the input of filters), label, count, selected, available}]}], breadcrumbs [{id, name}], notes. A hub page (shi...) answers kind hub: title, count, items [{position, prid, title, url, image, price, currency, strike_price, condition, seller, availability_text, promotions, marketplace_text, section}], listings [{name, url, id, kind}] (its listings, the input of get_fnac_category / get_fnac_deals). Prices are the public prices shown to a visitor who is not logged in; strike_price is the crossed-out price as shown by Fnac; member (adherent / Fnac+) offers are the text shown, never a computed price. An unknown id is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      category: z.string().min(2).max(1000)
        .describe("A category id as the site writes it in its links (f7795 product family, nsh130385 listing, shi59030 hub; from categories) or a link to that page."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_sellers", "rating"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_sellers or rating: the storefront's own sort options."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet values to apply, as facets[].values[].filter lists them (e.g. \"21!16181\" or \"Apple!attributes.brand__Marque\"), at most 10. Example: [\"21!16181\"]."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (1-100), 20 products a page; total_pages says how deep the list goes."),
    },
    post("category"),
  );

  server.tool(
    "get_fnac_categories",
    "The site plan of Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. Returns sections [{title, groups [{title, links [{name, url, id, kind (listing, hub, other)}]}]}] (ids are the input of get_fnac_category and deals), deal_pages [{name, id, url, kind}] (Ventes Flash, Bons plans and similar pages), count, link_count, site, host, country, language, currency, notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
    },
    post("categories"),
  );

  server.tool(
    "get_fnac_deals",
    "A deal page of Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. (Ventes Flash, Bons plans: an nsh... listing or an shi... hub, by id or link; categories deal_pages lists them): the products with their price and the crossed-out price as shown by Fnac, sort, filters and paging on listings. Returns site, host, country, language, currency, deal, url, kind (listing), title, sort, filters_requested, filters_applied [{facet_id, name, values, labels}], page, per_page, total, total_pages, has_more, count, items [{position, prid (the input of get_fnac_product, offers, reviews, store-stock), catalog, title, url, image, family, brand, price, currency, strike_price, discount_text, member_offer_text, store_pickup_price {price, label} (books: the in-store pickup price as shown), condition (new, like-new, very-good, good, acceptable), seller {name (returned for Fnac and professional sellers), type (fnac, professional, other), fulfilled_by_fnac}, availability_online, availability_store, delivery_text, rating, review_count, labo_fnac_score, energy_class, promotions [{code, text}], marketplace_offers [{label, count, min_price, condition}], key_specs [{label, value}]}], facets [{name, values [{filter (the input of filters), label, count, selected, available}]}], breadcrumbs [{id, name}], notes. A hub page (shi...) answers kind hub: title, count, items [{position, prid, title, url, image, price, currency, strike_price, condition, seller, availability_text, promotions, marketplace_text, section}], listings [{name, url, id, kind}] (its listings, the input of get_fnac_category / get_fnac_deals). Prices are the public prices shown to a visitor who is not logged in; strike_price is the crossed-out price as shown by Fnac; member (adherent / Fnac+) offers are the text shown, never a computed price. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      deal: z.string().min(2).max(1000)
        .describe("A deal page id (nsh... listing or shi... hub; categories deal_pages lists them, e.g. Ventes Flash, Bons plans) or a link to that page. Example: nsh469037."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_sellers", "rating"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_sellers or rating: the storefront's own sort options."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet values to apply, as facets[].values[].filter lists them (e.g. \"21!16181\" or \"Apple!attributes.brand__Marque\"), at most 10. Example: [\"21!16181\"]."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page (1-100), 20 products a page; total_pages says how deep the list goes."),
    },
    post("deals"),
  );

  server.tool(
    "get_fnac_product",
    "One product on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. by prid or link: site, host, country, language, currency, prid_requested, prid_matches, prid, title, url, brand, ean, sku, product_type, authors (books), images, breadcrumbs [{name, url}], price, currency, strike_price, price_labels, eco_part {amount, text} (the environmental fee included in the price, as shown), store_pickup_price {price, label} (books: -5% in-store pickup price as shown), condition, seller {name, type, fulfilled_by_fnac}, availability {status, online_text, ship_text, store_text, store_pickup_text}, delivery_options [{name, price_text, date_text}], marketplace {offers [{label, count, min_price, condition}] (e.g. \"40 occasions dès 403,99 €\"), featured_offers [{seller {name, rating, sales_count, name_withheld}, condition, condition_label, price, strike_price, badge, delivery_text}]}, rating, review_count, rating_histogram [{stars, count}], labo_fnac_score, energy_class, specs [{label, value}], variants [{name, selected, options [{label, prid, url, selected, available}]}], promotions (offer texts as shown, incl. member offers), notes. Prices are the public prices shown to a visitor who is not logged in; strike_price is the crossed-out price as shown by Fnac; member (adherent / Fnac+) offers are the text shown, never a computed price. An unknown prid is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      prid: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("Fnac product number (items[].prid, the digits after /a in a product link). Example: 18573408."),
      url: z.string().min(15).max(1000).optional()
        .describe("Or a product link on any of the storefronts (a link whose path holds /a<prid>); the link decides the storefront."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
    },
    post("product"),
  );

  server.tool(
    "get_fnac_offers",
    "The marketplace offers of one product on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. (not fnac.ch: no marketplace there), 10 a page, filtered by condition (all, new, used) and sorted as the site sorts them: site, host, country, language, currency, prid, product_url, condition, sort, page, per_page, total_pages, has_more, count, conditions [{condition, label, available, selected}], offers [{position, seller {name, rating, review_count, name_withheld}, condition (new, used, refurbished), condition_label, price, strike_price, badge, delivery_text, shipping_fee, shipping_text}], notes. Seller names are returned on new and refurbished offers; on used offers the name is withheld (private individuals can sell used items). 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      prid: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("Fnac product number (items[].prid, the digits after /a in a product link). Example: 18573408."),
      url: z.string().min(15).max(1000).optional()
        .describe("Or a product link on any of the storefronts (a link whose path holds /a<prid>); the link decides the storefront."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      condition: z.enum(["all", "new", "used"]).optional()
        .describe("all (default), new or used (the site's Occasion filter, which includes refurbished offers)."),
      sort: z.enum(["relevance", "best_sellers", "price_asc", "price_desc", "seller_rating", "delivery_time"]).optional()
        .describe("relevance (default), best_sellers, price_asc, price_desc, seller_rating or delivery_time."),
      page: z.number().int().min(1).max(50).optional()
        .describe("Page (1-50), 10 offers a page."),
    },
    post("offers"),
  );

  server.tool(
    "get_fnac_reviews",
    "Customer reviews of one product on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request., 10 a page, sorted newest, most_helpful, rating_desc or rating_asc: site, host, country, language, currency, prid, product_title, rating, review_count, histogram [{stars, count}], sort, page, per_page, total_pages, has_more, count, reviews [{id, rating, title, text, verified, origin_label, posted_date, purchase_date, trust_status, helpful_yes, helpful_no}], notes. Reviewer names and profile links are never returned. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      prid: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("Fnac product number (items[].prid, the digits after /a in a product link). Example: 18573408."),
      url: z.string().min(15).max(1000).optional()
        .describe("Or a product link on any of the storefronts (a link whose path holds /a<prid>); the link decides the storefront."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      sort: z.enum(["newest", "most_helpful", "rating_desc", "rating_asc"]).optional()
        .describe("newest (default), most_helpful, rating_desc or rating_asc."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page (1-500), 10 reviews a page."),
    },
    post("reviews"),
  );

  server.tool(
    "get_fnac_store_stock",
    "In-store availability of one product at the Fnac stores nearest a point (latitude + longitude) or a postcode, on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. Returns site, host, country, language, currency, prid, latitude, longitude, postcode, count, availability_counts, stores [{store_id, name, address_lines, postcode, city, latitude, longitude, distance_text, distance_km, phone (store switchboard), opening_hours_text, exceptional_hours_text, store_type, url, stock_label (as the store writes it), availability_status (as the site writes it: CandC, Few, InStore, NotAvailable, NoStoreStock), pickup_label, can_reserve}], notes. A postcode is located through the site's own store finder (same price). An unknown postcode is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      prid: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("Fnac product number (items[].prid, the digits after /a in a product link). Example: 18573408."),
      url: z.string().min(15).max(1000).optional()
        .describe("Or a product link on any of the storefronts (a link whose path holds /a<prid>); the link decides the storefront."),
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      latitude: z.number().min(-90).max(90).optional()
        .describe("Latitude of the point to search around (with longitude). Example: 48.8566."),
      longitude: z.number().min(-180).max(180).optional()
        .describe("Longitude (with latitude). Example: 2.3522."),
      postcode: z.string().min(3).max(10).optional()
        .describe("Or a postcode of the storefront's country (75001, 1000, 28013, 1200-195, 1201), located through the site's own store finder."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_fnac_stores",
    "The Fnac stores nearest a point (latitude + longitude) or a postcode, on Fnac (fnac.com France, fnac.be in French and Dutch, fnac.pt, fnac.es and fnac.ch), chosen with site; prices in EUR (CHF on fnac.ch). Scavio fetches the public page on request. Returns site, host, country, language, currency, latitude, longitude, postcode, count, stores [{store_id, name, address_lines, postcode, city, latitude, longitude, distance_text, distance_km, phone (store switchboard), opening_hours_text, exceptional_hours_text, store_type, url}], notes. An unknown postcode is a charged 404. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. fnac.com pages can take 20-60 s, the other storefronts less: allow a client timeout of at least 180 s.",
    {
      site: z.enum(["fr", "be-fr", "be-nl", "pt", "es", "ch"]).optional()
        .describe("Storefront: fr (fnac.com, default), be-fr (fr.fnac.be), be-nl (nl.fnac.be), pt (fnac.pt), es (fnac.es) or ch (fr.fnac.ch, prices in CHF, no marketplace). All others EUR. A link input decides the storefront itself."),
      latitude: z.number().min(-90).max(90).optional()
        .describe("Latitude of the point to search around (with longitude). Example: 48.8566."),
      longitude: z.number().min(-180).max(180).optional()
        .describe("Longitude (with latitude). Example: 2.3522."),
      postcode: z.string().min(3).max(10).optional()
        .describe("Or a postcode of the storefront's country (75001, 1000, 28013, 1200-195, 1201), located through the site's own store finder."),
    },
    post("stores"),
  );
}
