import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/pccomponentes.ts: PcComponentes (pccomponentes.com and its es pt fr it de be
// storefronts, EUR). 1 credit a call. Rules the backend enforces and zod here does not: product takes product_id, slug
// or url; deals are Spain only. No zod `.default()`: the MCP SDK would post a defaulted field on every call. Prices,
// was / strike / recommended prices and promotions are returned as shown by PcComponentes; Scavio computes no saving.

export function registerPccomponentesTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/pccomponentes/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_pccomponentes",
    "Search PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By keyword, 40 per page, with the site's sorts and its price range, condition (new / refurbished), seller type (PcComponentes / marketplace) and brand filters. Returns query, country, language, locale, currency (EUR), site, url, page, page_size, sort, total, total_pages, has_more, count, items [{position, product_id, name, brand, mpn, url, slug, condition (new, refurbished), refurbished_grade, price, currency, strike_price, discount_percent, discount_amount, lowest_prices, price_badges, deal_labels, shipping_cost, free_shipping, delivery {from, to}, rating (0-5), rating_count, seller (business name), sold_by_pccomponentes, category {id, name, slug}, top_attributes, variants [{axis, values [{name, slug}]}], image}], facets {price_range, categories, brands [{id, name, slug, count}], condition, seller_type}, filters_applied. PcComponentes may narrow a keyword to one category on its own: filters_applied.categories says so. Prices are EUR including VAT. strike_price, discount_percent, lowest_prices {all_time, last_30_days, last_60_days, last_90_days} and price_badges are reference and lowest-price figures as shown by PcComponentes, copied as shown. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(150)
        .describe("Search keywords, as a shopper types them (a product id also works). Example: ssd 1tb."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_selling", "discount", "top_rated", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_selling, discount (largest discount as shown), top_rated or newest."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-based (total_pages in the answer)."),
      price_min: z.number().min(0).max(1000000).optional()
        .describe("Lowest price in EUR. Example: 50."),
      price_max: z.number().min(0).max(1000000).optional()
        .describe("Highest price in EUR. Example: 200."),
      condition: z.enum(["new", "refurbished"]).optional()
        .describe("new: new products; refurbished: refurbished units."),
      seller_type: z.enum(["pccomponentes", "marketplace"]).optional()
        .describe("Products sold by PcComponentes, or by marketplace sellers."),
      brands: z.array(z.union([z.string().regex(/^\d{1,9}$/), z.number().int().min(1)])).min(1).max(10).optional()
        .describe("Brand ids as facets.brands[].id lists them (e.g. 486 for Crucial). Example: [\"486\"]."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("search"),
  );

  server.tool(
    "get_pccomponentes_product",
    "One product of PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By product_id, slug or link, on any storefront. Returns country, language, locale, currency (EUR), site, product_id, name, url, slug, ean, mpn, brand, category, department, breadcrumbs, condition, refurbished_grade, defect_detail (refurbished units), highlights, price, strike_price {price, type (PVPR: the recommended retail price), discount_percent, discount_amount, valid_until}, msrp, lowest_prices {last_30_days, last_60_days, last_90_days, all_time, previous_price} (as shown by PcComponentes), price_badges, in_stock, stock_units (PcComponentes' own exact units; negative = backorder), backorder, delivery {from, to, text}, shipping_cost, free_shipping, energy_label {class, label_image, label, product_information_sheet}, attributes, specs [{name, value}], offers [{seller (business name), seller_slug, sold_by_pccomponentes, buy_box, seller_rating, seller_rating_count, condition, price, price_excl_vat, vat_percent, shipping_from, free_shipping, delivery, availability, stock_units, quantity}] (every seller offer on the page), store_stock [{store, in_stock}] (the six Spanish shops, on country es), rating (0-5), rating_10, rating_count, reviews_with_text, recommend_count, rating_breakdown, review_summary (PcComponentes' own pros / cons summary), questions_total, questions (up to 16, as the product page carries them, with answers, no names), faqs, variants, images, other_markets [{country, language, url}]. Offers and store stock come with the product (no separate endpoints). Prices are EUR including VAT. strike_price, discount_percent, lowest_prices {all_time, last_30_days, last_60_days, last_90_days} and price_badges are reference and lowest-price figures as shown by PcComponentes, copied as shown. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      product_id: z.union([z.string().regex(/^\d{1,10}$/), z.number().int().min(1)]).optional()
        .describe("The PcComponentes product id (items[].product_id). The same on every storefront. Example: 307638."),
      slug: z.string().min(1).max(300).optional()
        .describe("The product slug on the requested storefront (items[].slug). Slugs differ per storefront. Example: disco-duro-crucial-bx500-1tb-disco-ssd-sata3-540mb-s."),
      url: z.string().min(10).max(600).optional()
        .describe("A product link on any PcComponentes storefront (items[].url). With a different country, the same product on that storefront is returned."),
      refurbished: z.string().min(1).max(30).optional()
        .describe("A refurbished unit's grade as a card's link carries it (?refurbished=<grade>). With product_id, the refurbished card is chosen. Example: functional."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("product"),
  );

  server.tool(
    "get_pccomponentes_reviews",
    "Customer reviews of one product of PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By product_id, in the site's own relevance order (the order offered), up to 50 per page. Returns country, language, locale, currency (EUR), site, product_id, order, page, page_size, count, has_more, reviews [{review_id, rating (0-5), rating_10, price_rating_10, recommended, text, advantages, disadvantages, language, original_language, machine_translated, date, likes, replies, images, product}]. No reviewer names. The total is on the product endpoint (rating_count, reviews_with_text). 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      product_id: z.union([z.string().regex(/^\d{1,10}$/), z.number().int().min(1)])
        .describe("The PcComponentes product id (items[].product_id). Example: 307638."),
      page: z.number().int().min(1).max(1000).optional()
        .describe("Page, 1-based."),
      page_size: z.number().int().min(1).max(50).optional()
        .describe("Reviews per page, at most 50 (default 20)."),
      order: z.literal("relevance").optional()
        .describe("relevance: the site's own order (the order offered)."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("reviews"),
  );

  server.tool(
    "get_pccomponentes_categories",
    "The category menu of PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. Returns country, language, locale, currency (EUR), site, count, sections, categories [{name, kind (category, brand, other), path, url, children}] as the storefront's menu shows them. Send a category path to category, a brand path to brand. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("categories"),
  );

  server.tool(
    "get_pccomponentes_category",
    "One category of PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By category path, 40 per page, sorted. Returns category, category_info {name, breadcrumbs, other_markets}, country, language, locale, currency (EUR), site, url, page, page_size, sort, total, total_pages, has_more, count, items [{position, product_id, name, brand, mpn, url, slug, condition (new, refurbished), refurbished_grade, price, currency, strike_price, discount_percent, discount_amount, lowest_prices, price_badges, deal_labels, shipping_cost, free_shipping, delivery {from, to}, rating (0-5), rating_count, seller (business name), sold_by_pccomponentes, category {id, name, slug}, top_attributes, variants [{axis, values [{name, slug}]}], image}], facets {price_range, categories, brands [{id, name, slug, count}], condition, seller_type}, filters_applied. Prices are EUR including VAT. strike_price, discount_percent, lowest_prices {all_time, last_30_days, last_60_days, last_90_days} and price_badges are reference and lowest-price figures as shown by PcComponentes, copied as shown. An unknown category is a charged 404. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      category: z.string().min(1).max(400)
        .describe("A category path as the categories endpoint lists it (categories[].path, e.g. tarjetas-graficas or tarjetas-graficas/nvidia on es; paths differ per storefront) or a category link."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_selling", "discount", "top_rated", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_selling, discount (largest discount as shown), top_rated or newest."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-based (total_pages in the answer)."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("category"),
  );

  server.tool(
    "get_pccomponentes_brand",
    "One brand's products on PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By brand slug, optionally within one category, 40 per page, sorted. Returns brand, category, brand_info {name, breadcrumbs, other_markets}, country, language, locale, currency (EUR), site, url, page, page_size, sort, total, total_pages, has_more, count, items [{position, product_id, name, brand, mpn, url, slug, condition (new, refurbished), refurbished_grade, price, currency, strike_price, discount_percent, discount_amount, lowest_prices, price_badges, deal_labels, shipping_cost, free_shipping, delivery {from, to}, rating (0-5), rating_count, seller (business name), sold_by_pccomponentes, category {id, name, slug}, top_attributes, variants [{axis, values [{name, slug}]}], image}], facets {price_range, categories, brands [{id, name, slug, count}], condition, seller_type}, filters_applied. Prices are EUR including VAT. strike_price, discount_percent, lowest_prices {all_time, last_30_days, last_60_days, last_90_days} and price_badges are reference and lowest-price figures as shown by PcComponentes, copied as shown. An unknown brand is a charged 404. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      brand: z.string().min(1).max(300)
        .describe("A brand slug (facets.brands[].slug, e.g. crucial, msi, logitech) or a brand link."),
      category: z.string().min(1).max(100).optional()
        .describe("Optional: one category slug of the brand (e.g. placas-base on es)."),
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_selling", "discount", "top_rated", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_selling, discount (largest discount as shown), top_rated or newest."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-based (total_pages in the answer)."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("brand"),
  );

  server.tool(
    "get_pccomponentes_deals",
    "The weekly top offers of PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. (Spain, pccomponentes.com), 20 per page, sorted (discount: largest discount as shown). Returns campaign {name, title}, country, language, locale, currency (EUR), site, url, page, page_size, sort, total, total_pages, has_more, count, items [{position, product_id, name, brand, mpn, url, slug, condition (new, refurbished), refurbished_grade, price, currency, strike_price, discount_percent, discount_amount, lowest_prices, price_badges, deal_labels, shipping_cost, free_shipping, delivery {from, to}, rating (0-5), rating_count, seller (business name), sold_by_pccomponentes, category {id, name, slug}, top_attributes, variants [{axis, values [{name, slug}]}], image}], facets {price_range, categories, brands [{id, name, slug, count}], condition, seller_type}, filters_applied; deal_labels carry the site's own campaign tags. The seller-type filter does not apply on this page, so it is not offered. Other storefronts: use search with sort discount. Prices are EUR including VAT. strike_price, discount_percent, lowest_prices {all_time, last_30_days, last_60_days, last_90_days} and price_badges are reference and lowest-price figures as shown by PcComponentes, copied as shown. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      sort: z.enum(["relevance", "price_asc", "price_desc", "best_selling", "discount", "top_rated", "newest"]).optional()
        .describe("relevance (default), price_asc, price_desc, best_selling, discount (largest discount as shown), top_rated or newest."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-based (total_pages in the answer)."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("deals"),
  );

  server.tool(
    "get_pccomponentes_seller",
    "A marketplace store on PcComponentes (pccomponentes.com, Spain's PC-hardware and electronics store, and its storefronts in Portugal, France, Italy, Germany and Belgium). Scavio fetches the public page on request. By store slug (offers[].seller_slug), on country es, pt, fr, it or de (the Belgian storefront has no store pages). Returns country, language, locale, currency (EUR), site, seller_slug, seller_id, name, legal_entity, legal_name and vat_number (companies), city, country, ships_from, status, premium, rating (0-5), rating_count, description, return_policy (companies), logo, other_markets, page, page_size (20), total_pages, has_more, count, items [{position, product_id, name, brand, mpn, url, slug, condition (new, refurbished), refurbished_grade, price, currency, strike_price, discount_percent, discount_amount, lowest_prices, price_badges, deal_labels, shipping_cost, free_shipping, delivery {from, to}, rating (0-5), rating_count, seller (business name), sold_by_pccomponentes, category {id, name, slug}, top_attributes, variants [{axis, values [{name, slug}]}], image}]. Emails, phone numbers and street addresses are never returned; a seller whose legal identity is a person's has its legal name, tax id and policy text withheld. An unknown store is a charged 404. 1 credit. A not-found is charged; failed calls and refused inputs are not. Usually 2-15 s; set a client timeout of at least 180 s.",
    {
      seller: z.string().min(1).max(300)
        .describe("A marketplace store slug (offers[].seller_slug of the product endpoint, e.g. ocasionia-store) or a store link."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page of the store's products, 20 each. Example: 1."),
      country: z.enum(["es", "pt", "fr", "it", "de", "be"]).optional()
        .describe("Storefront: es (pccomponentes.com, the default), pt (.pt), fr (.fr), it (.it), de (.de) or be (.be). Prices, sellers, delivery text and product links differ per storefront."),
      language: z.enum(["es", "pt", "fr", "it", "de", "nl"]).optional()
        .describe("For country be: nl (the default) or fr (the French Belgian storefront). Other countries have one language each."),
    },
    post("seller"),
  );
}
