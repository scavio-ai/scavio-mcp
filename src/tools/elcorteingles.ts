import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/elcorteingles.ts: El Corte Ingles (elcorteingles.es, Spain, country es;
// elcorteingles.pt, Portugal, country pt; EUR). 1 credit a call. Rules the backend enforces and zod here does not:
// product and store-stock take id, url or ean; search takes no filters (use category or brand); reviews are Spain
// only. PVPR is the supplier's recommended retail price, never a was price. No zod `.default()`: the MCP SDK would
// post a defaulted field on every call. Prices, was / strike / recommended prices and promotions are returned as shown
// by El Corte Ingles; Scavio computes no saving.

export function registerElCorteInglesTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/elcorteingles/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_elcorteingles",
    "Search products on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. by keywords with the site's sort and paging. A brand-like query is sent by the site to a brand or category page (redirected_to). Returns country, language, currency (EUR), query, sort, page_type, redirected_to, page, per_page (12), total, total_pages, has_more, count, items [{position, id (the input of get_elcorteingles_product), title, brand {name, slug}, price (selling price), pvpr (the struck-through price El Corte Inglés labels PVPR: the supplier's recommended retail price, as shown; null when none), discount_percent (as shown), currency, price_range {min, max} (when variants differ), promo_texts, ean, reference, mpn, energy_class, status, available, seller {name (business name), marketplace}, categories, variant_count, variants [{colour, label, value, ean, reference, price, pvpr, discount_percent, status, available}], image, url}], sorts_available [{sort, label}], notes. Facet value counts are loaded in the browser and are not returned. Filters: use category or brand. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(100)
        .describe("Keywords. Example: funda movil."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      sort: z.enum(["recommended", "best_sellers", "price_asc", "price_desc", "newest", "availability", "name_asc", "name_desc", "discount_desc", "rating_desc"]).optional()
        .describe("The site's sort options: recommended, best_sellers, price_asc, price_desc, newest, availability, name_asc, name_desc, discount_desc, rating_desc. Without it: the site's own order."),
      page: z.number().int().min(1).max(300).optional()
        .describe("Page (1-300), 12 products per page."),
    },
    post("search"),
  );

  server.tool(
    "get_elcorteingles_product",
    "One product on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. by id or link, with every variant's availability: country, language, currency (EUR), id_requested, id, id_matches, title, brand, categories, breadcrumb, ean, reference, mpn, colour, variant_label, variant_value, price (selling price), pvpr (the struck-through price El Corte Inglés labels PVPR: the supplier's recommended retail price, as shown; null when none), discount_percent (as shown), currency, minimum_prices [{origin, total_price}] (as listed by the site), status, available, availability {status, available, home_delivery, store_pickup, express_2h, click_and_car, pickup_at_partner_points, delivery_date, delivery_date_exact, delivery_type}, delivery_estimate {from, to}, energy_class, seller {name, marketplace, id}, promotions [{title, details, badge}], specs [{name, value}], returns {policy, costs}, financing [{type, min_annual_rate, max_annual_rate}], insurance {name, sold_by, price, years, following_yearly_price}, manufacturer {legal_name}, variant_count, variants [{colour, label, value, ean, reference, price, pvpr, discount_percent, status, available, availability}], images, url, notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      id: z.string().min(1).max(40).optional()
        .describe("A product id (items[].id): A followed by digits, or MP_<seller>_<EAN> for a marketplace item. Example: A200840930."),
      url: z.string().min(1).max(600).optional()
        .describe("A product link from elcorteingles.es or elcorteingles.pt, instead of id (the link decides the country and, when it carries an EAN, the variant)."),
      ean: z.string().min(8).max(14).optional()
        .describe("A variant's EAN (variants[].ean) to pick one size or colour. Example: 8806096707142."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
    },
    post("product"),
  );

  server.tool(
    "get_elcorteingles_store_stock",
    "Store-by-store availability of one product (or one variant, by ean) on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request., for a province or a list of stores, as the product page shows it: country, language, currency (EUR), id_requested, id, title, ean, reference, province, store_ids, count, in_stock_count, stores [{id, name, locality, province_code, in_stock, pickup_available, pickup_date, express_2h_available, click_and_car_available, pickup_points}], notes. in_stock is the site's \"stock available\" at that store; unit counts are not shown by El Corte Inglés and are not returned. Spain: province or store_ids required; Portugal: both stores by default. Marketplace items are not stocked in stores (no rows). 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      id: z.string().min(1).max(40).optional()
        .describe("A product id (items[].id): A followed by digits, or MP_<seller>_<EAN> for a marketplace item. Example: A200840930."),
      url: z.string().min(1).max(600).optional()
        .describe("A product link from elcorteingles.es or elcorteingles.pt, instead of id (the link decides the country and, when it carries an EAN, the variant)."),
      ean: z.string().min(8).max(14).optional()
        .describe("A variant's EAN (variants[].ean) to pick one size or colour. Example: 8806096707142."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      province: z.union([z.string().min(1).max(2), z.number().int().min(0).max(99)]).optional()
        .describe("Spain: a 2-digit province code (stores[].address.province_code, e.g. 08 Barcelona, 28 Madrid). province or store_ids is required in Spain; Portugal needs neither."),
      store_ids: z.array(z.union([z.string().min(1).max(4), z.number().int().min(0).max(9999)])).max(20).optional()
        .describe("Store ids (stores[].id), at most 20, in at most 2 provinces per request; with province: those stores of the province. Example: [\"0974\", \"0994\"]."),
    },
    post("store-stock"),
  );

  server.tool(
    "get_elcorteingles_stores",
    "The pickup centres of El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. (department stores, Hipercor, supermarket and other centres the store locator lists): country, language, currency (EUR), province, count, stores [{id, name, phone (store switchboard), address {street, postal_code, locality, province_code, province_name}, latitude, longitude, hours [{day, opens, closes}], click_and_collect}], provinces [{code, name}], notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      province: z.union([z.string().min(1).max(2), z.number().int().min(0).max(99)]).optional()
        .describe("Only the stores of this province (2-digit code, provinces[].code). Example: 28."),
    },
    post("stores"),
  );

  server.tool(
    "get_elcorteingles_categories",
    "The menu tree of El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. Returns country, language, currency (EUR), path, depth, parent, count, node_count, categories [{label, id, level, path (the input of get_elcorteingles_category), url, external, supermarket, child_count, children}], notes. depth levels (default 2); path returns one branch. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      path: z.string().min(1).max(300).optional()
        .describe("One branch of the tree (categories[].path). Without it: the whole tree from the top. Example: /electronica/."),
      depth: z.number().int().min(1).max(6).optional()
        .describe("How many levels to return (1-6, default 2)."),
    },
    post("categories"),
  );

  server.tool(
    "get_elcorteingles_category",
    "A category's product listing on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. with the site's facet filters (brand, price, discount, delivery time, colour, energy class, rating, attributes), sort and paging: country, language, currency (EUR), path, category, filters, sort, page_type, resolved_path, page, per_page (12), total, total_pages, has_more, count, items [{position, id (the input of get_elcorteingles_product), title, brand {name, slug}, price (selling price), pvpr (the struck-through price El Corte Inglés labels PVPR: the supplier's recommended retail price, as shown; null when none), discount_percent (as shown), currency, price_range {min, max} (when variants differ), promo_texts, ean, reference, mpn, energy_class, status, available, seller {name (business name), marketplace}, categories, variant_count, variants [{colour, label, value, ean, reference, price, pvpr, discount_percent, status, available}], image, url}], sorts_available [{sort, label}], notes. Facet value counts are loaded in the browser and are not returned. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      path: z.string().min(1).max(600)
        .describe("A category path (categories[].path); a path that already carries facet segments (brand::LG/) is taken as is. Example: /electronica/tv/."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(20)])).optional()
        .describe("The site's facets as facet -> values (brand, price, discount, delivery_time, basic_colour, energy_classification, rating, attr.<name>), e.g. { \"brand\": [\"LG\"], \"discount\": [\"11->21\"] }; at most 6 facets. Example: {\"brand\": [\"LG\"]}."),
      sort: z.enum(["recommended", "best_sellers", "price_asc", "price_desc", "newest", "availability", "name_asc", "name_desc", "discount_desc", "rating_desc"]).optional()
        .describe("The site's sort options: recommended, best_sellers, price_asc, price_desc, newest, availability, name_asc, name_desc, discount_desc, rating_desc. Without it: the site's own order."),
      page: z.number().int().min(1).max(300).optional()
        .describe("Page (1-300), 12 products per page."),
    },
    post("category"),
  );

  server.tool(
    "get_elcorteingles_brand",
    "A brand's product listing on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. (/marcas/<brand>/, optionally within a category), with facet filters, sort and paging: country, language, currency (EUR), brand, brand_name, category, filters, sort, page_type, resolved_path, page, per_page (12), total, total_pages, has_more, count, items [{position, id (the input of get_elcorteingles_product), title, brand {name, slug}, price (selling price), pvpr (the struck-through price El Corte Inglés labels PVPR: the supplier's recommended retail price, as shown; null when none), discount_percent (as shown), currency, price_range {min, max} (when variants differ), promo_texts, ean, reference, mpn, energy_class, status, available, seller {name (business name), marketplace}, categories, variant_count, variants [{colour, label, value, ean, reference, price, pvpr, discount_percent, status, available}], image, url}], sorts_available [{sort, label}], notes. Facet value counts are loaded in the browser and are not returned. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      brand: z.string().min(1).max(120)
        .describe("A brand slug (items[].brand.slug, e.g. lg, nike, el-corte-ingles) or a /marcas/<brand>/ link."),
      category: z.string().min(1).max(300).optional()
        .describe("A category path within the brand (e.g. electronica or /electronica/tv/)."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(20)])).optional()
        .describe("The site's facets as facet -> values (brand, price, discount, delivery_time, basic_colour, energy_classification, rating, attr.<name>), e.g. { \"brand\": [\"LG\"], \"discount\": [\"11->21\"] }; at most 6 facets. Example: {\"brand\": [\"LG\"]}."),
      sort: z.enum(["recommended", "best_sellers", "price_asc", "price_desc", "newest", "availability", "name_asc", "name_desc", "discount_desc", "rating_desc"]).optional()
        .describe("The site's sort options: recommended, best_sellers, price_asc, price_desc, newest, availability, name_asc, name_desc, discount_desc, rating_desc. Without it: the site's own order."),
      page: z.number().int().min(1).max(300).optional()
        .describe("Page (1-300), 12 products per page."),
    },
    post("brand"),
  );

  server.tool(
    "get_elcorteingles_deals",
    "The discounts page of a category on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request. (/descuentos/<category>/): products shown with a struck-through PVPR, with sort and paging: country, language, currency (EUR), category, sort, page_type, resolved_path, page, per_page (12), total, total_pages, has_more, count, items [{position, id (the input of get_elcorteingles_product), title, brand {name, slug}, price (selling price), pvpr (the struck-through price El Corte Inglés labels PVPR: the supplier's recommended retail price, as shown; null when none), discount_percent (as shown), currency, price_range {min, max} (when variants differ), promo_texts, ean, reference, mpn, energy_class, status, available, seller {name (business name), marketplace}, categories, variant_count, variants [{colour, label, value, ean, reference, price, pvpr, discount_percent, status, available}], image, url}], sorts_available [{sort, label}], notes. Facet value counts are loaded in the browser and are not returned. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category: z.string().min(1).max(300)
        .describe("A category path (e.g. electronica, hogar, /electronica/tv/)."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
      sort: z.enum(["recommended", "best_sellers", "price_asc", "price_desc", "newest", "availability", "name_asc", "name_desc", "discount_desc", "rating_desc"]).optional()
        .describe("The site's sort options: recommended, best_sellers, price_asc, price_desc, newest, availability, name_asc, name_desc, discount_desc, rating_desc. Without it: the site's own order."),
      page: z.number().int().min(1).max(300).optional()
        .describe("Page (1-300), 12 products per page."),
    },
    post("deals"),
  );

  server.tool(
    "get_elcorteingles_suggestions",
    "The search box's suggestions on El Corte Inglés (elcorteingles.es, Spain, or elcorteingles.pt, Portugal, chosen with country); prices in EUR as shown by El Corte Inglés. Scavio fetches the public page on request, for typed text: country, language, currency (EUR), term, count, keywords [{label, query, path}], brands, categories, products, notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      term: z.string().min(1).max(100)
        .describe("What a visitor has typed in the search box. Example: zapatillas."),
      country: z.enum(["es", "pt"]).optional()
        .describe("es (default: elcorteingles.es, Spain, Spanish) or pt (elcorteingles.pt, Portugal, Portuguese). Both EUR."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_elcorteingles_reviews",
    "Customer reviews of a product on elcorteingles.es (Spain; the Portuguese site publishes no review pages): id, product_name, page, rating (average, 1-5), review_count, total_pages, has_more, count, reviews [{id, rating, title, text, date}], summary {text, disclaimer, created_at} (the site's own review summary, page 1), notes. Reviewer names and locations are never returned. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      id: z.string().min(1).max(20).optional()
        .describe("An El Corte Inglés product id (items[].id, A followed by digits). Example: A200840930."),
      url: z.string().min(1).max(600).optional()
        .describe("An elcorteingles.es product link, instead of id."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page: 1 has the 8 newest reviews, every later page 30."),
      country: z.literal("es").optional()
        .describe("es (the Portuguese site publishes no review pages)."),
    },
    post("reviews"),
  );
}
