import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/currys.ts: Currys (currys.co.uk, GBP, country gb; currys.ie, EUR, country ie). 1
// credit a call; search_currys 2. Rules the backend enforces and zod here does not: product and reviews take id or
// url; stores take lat + lng. Delivery options and store stock are not available. No zod `.default()`: the MCP SDK
// would post a defaulted field on every call. Prices, was / strike / recommended prices and promotions are returned as
// shown by Currys; Scavio computes no saving.

export function registerCurrysTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/currys/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_currys",
    "Search products on Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request. by keywords, with a sort (best_match, price_asc, price_desc, rating, newest), page and page size (20 / 30 / 50) and filters (brand, type, min_rating, price range in GBP / EUR, other facet values). A term Currys sends to a category page (e.g. \"fridge freezer\") returns that category's listing, with redirected_to_category {path, name, category_id}. Returns country, site, currency, query, sort, filters, options_applied, redirected_to_category, page, page_size, total, total_pages, has_more, count, items [{position, id (8 digits, the input of get_currys_product and reviews), name, brand, product_code, ean, price (the selling price the page shows), price_text, currency, save_text and was_price_text verbatim as shown by Currys (with the reference period Currys prints), was_price, monthly_credit_text, rating, review_count, key_features [{name, value}], offer, more_offers, energy_class, energy_label_url, product_fiche_url, delivery_available, collection_available, category_path, condition (new or refurbished, from the name), condition_grade, image, url}], facets [{key, label, param, values [{label, value, count, selected}]}] (brand / type / rating values are the inputs of brand / type / min_rating; other facets go in filters as {param, value}; price values carry price_min / price_max; browse-by-category values carry a category path), notes. Delivery options by postcode and store stock / click & collect are not available. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(100)
        .describe("Keywords, as typed in the Currys search box. Example: samsung galaxy buds."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
      sort: z.enum(["best_match", "price_asc", "price_desc", "rating", "newest"]).optional()
        .describe("best_match, price_asc, price_desc, rating (customer rating) or newest. Without it: the site's own order."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200)."),
      page_size: z.union([z.literal(20), z.literal(30), z.literal(50)]).optional()
        .describe("Products per page: 20 (default), 30 or 50."),
      brand: z.string().min(1).max(60).optional()
        .describe("A brand as the brand facet writes it (facets[] key by-brand, values[].value, e.g. SAMSUNG)."),
      type: z.string().min(1).max(80).optional()
        .describe("A product type as the type facet writes it (facets[] key type, values[].value). Example: Smart TVs."),
      min_rating: z.number().int().min(1).max(5).optional()
        .describe("Customer rating of at least this many stars (1-5)."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(12)]).optional()
        .describe("Lowest price in the market's currency (GBP / EUR). Example: 100."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(12)]).optional()
        .describe("Highest price in the market's currency (GBP / EUR). Example: 400."),
      filters: z.array(z.object({ param: z.string().min(1).max(40), value: z.string().min(1).max(100) })).max(6).optional()
        .describe("Other facet values: {param, value} from facets[].param and facets[].values[].value (e.g. {param: \"searchFilter14\", value: \"8 kg\"}), one value per facet, at most 6."),
    },
    post("search"),
  );

  server.tool(
    "get_currys_category",
    "A product listing on Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request. Returns a category path or link (categories), a brand page or a deals page, with the same sort, paging and filters as search. Returns country, site, currency, category {path, name, category_id, url}, sort, filters, page, page_size, total, total_pages, has_more, count, items [{position, id (8 digits, the input of get_currys_product and reviews), name, brand, product_code, ean, price (the selling price the page shows), price_text, currency, save_text and was_price_text verbatim as shown by Currys (with the reference period Currys prints), was_price, monthly_credit_text, rating, review_count, key_features [{name, value}], offer, more_offers, energy_class, energy_label_url, product_fiche_url, delivery_available, collection_available, category_path, condition (new or refurbished, from the name), condition_grade, image, url}], facets [{key, label, param, values [{label, value, count, selected}]}] (brand / type / rating values are the inputs of brand / type / min_rating; other facets go in filters as {param, value}; price values carry price_min / price_max; browse-by-category values carry a category path), notes. A path that is not a product listing is a charged 404. Delivery options by postcode and store stock / click & collect are not available. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      category: z.string().min(1).max(300)
        .describe("A listing path (categories groups[].categories[].path, search facets browse-by-category values[].value) or a currys.co.uk / currys.ie listing link. Brand pages (/tv-and-audio/televisions/tvs/sony) and deal pages (/epic-deals/tvs-epic-deals) work too. Example: /computing/laptops/laptops."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
      sort: z.enum(["best_match", "price_asc", "price_desc", "rating", "newest"]).optional()
        .describe("best_match, price_asc, price_desc, rating (customer rating) or newest. Without it: the site's own order."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200)."),
      page_size: z.union([z.literal(20), z.literal(30), z.literal(50)]).optional()
        .describe("Products per page: 20 (default), 30 or 50."),
      brand: z.string().min(1).max(60).optional()
        .describe("A brand as the brand facet writes it (facets[] key by-brand, values[].value, e.g. SAMSUNG)."),
      type: z.string().min(1).max(80).optional()
        .describe("A product type as the type facet writes it (facets[] key type, values[].value). Example: Smart TVs."),
      min_rating: z.number().int().min(1).max(5).optional()
        .describe("Customer rating of at least this many stars (1-5)."),
      price_min: z.union([z.number().min(0), z.string().min(1).max(12)]).optional()
        .describe("Lowest price in the market's currency (GBP / EUR). Example: 100."),
      price_max: z.union([z.number().min(0), z.string().min(1).max(12)]).optional()
        .describe("Highest price in the market's currency (GBP / EUR). Example: 400."),
      filters: z.array(z.object({ param: z.string().min(1).max(40), value: z.string().min(1).max(100) })).max(6).optional()
        .describe("Other facet values: {param, value} from facets[].param and facets[].values[].value (e.g. {param: \"searchFilter14\", value: \"8 kg\"}), one value per facet, at most 6."),
    },
    post("category"),
  );

  server.tool(
    "get_currys_product",
    "One product on Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request. by its 8-digit id or link: country, site, currency, id_requested, id_matches, id, product_code, name, brand, ean, category_id, price (the selling price the page shows), price_text, currency, save_text and was_price_text verbatim as shown by Currys (with the reference period Currys prints), was_price, monthly_credit_text, offers (the deals the page lists), availability, delivery_methods, delivery_available, collection_available, delivery_rates [{label, price}], return_days, condition, condition_grade, rating, review_count, energy_class, energy_label_url, product_fiche_url, care_plans [{name, price}], installation_options [{name, price, price_text}], variants [{id, name, size, color, price, url}], varies_by, specifications [{group, items [{name, value}]}], images, breadcrumbs, url, notes. An unknown id is a charged 404. Delivery options by postcode and store stock / click & collect are not available. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      id: z.union([z.string().min(1).max(20), z.number().int().positive()]).optional()
        .describe("An 8-digit Currys product id (items[].id). id or url is required. Example: 10274386."),
      url: z.string().min(1).max(500).optional()
        .describe("A currys.co.uk or currys.ie product link, instead of id (the link decides the market)."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
    },
    post("product"),
  );

  server.tool(
    "get_currys_reviews",
    "A product's public customer reviews on Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request., by id or link, with a sort (newest, highest_rating, lowest_rating) and paging: country, site, currency, product_id, sort, page, page_size, total, total_pages, has_more, count, summary {average_rating, review_count, star_counts {5..1}, attribute_ratings}, reviews [{id, rating, text, created_at, helpful_votes, verified_purchase, attribute_ratings [{name, rating, max}], product_name, locale, source}], notes. Reviewer names and locations are never returned. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      id: z.union([z.string().min(1).max(20), z.number().int().positive()]).optional()
        .describe("An 8-digit Currys product id. id or url is required. Example: 10274386."),
      url: z.string().min(1).max(500).optional()
        .describe("A currys.co.uk or currys.ie product link, instead of id."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
      sort: z.enum(["newest", "highest_rating", "lowest_rating"]).optional()
        .describe("newest (default), highest_rating or lowest_rating."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page (1-500)."),
      page_size: z.union([z.literal(20), z.literal(50)]).optional()
        .describe("Reviews per page: 20 (default) or 50."),
    },
    post("reviews"),
  );

  server.tool(
    "get_currys_stores",
    "Currys stores near a point (lat / lng in decimal degrees), ordered by distance, from the store finder of Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request. Returns country, site, currency, lat, lng, site_radius, count, stores [{position, id, name, address {line1, line2, city, postcode, country}, latitude, longitude, distance_miles, today_hours, hours, services, closure_dates, collection_only, url}], notes. The store finder takes coordinates, not a postcode. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      lat: z.union([z.number(), z.string().min(1).max(20)])
        .describe("Latitude in decimal degrees. Example: 53.4794."),
      lng: z.union([z.number(), z.string().min(1).max(20)])
        .describe("Longitude in decimal degrees. Example: -2.2453."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
    },
    post("stores"),
  );

  server.tool(
    "get_currys_suggestions",
    "The search box's suggestions on Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request, for typed text: country, site, currency, query, count, categories [{name, url, path}], products [{position, id, name, price, price_text, currency, rating, review_count, condition, condition_grade, image, url}], pages [{title, url}], notes. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      query: z.string().min(1).max(60)
        .describe("What a visitor has typed in the search box. Example: iphone."),
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_currys_categories",
    "The category menu of Currys (currys.co.uk, Great Britain, GBP) or Currys Ireland (currys.ie, EUR), chosen with country. Scavio fetches the public page on request. Returns country, site, currency, count, groups [{key, name, path, url, categories [{name, id, path, url, children [...]}]}], notes. path is the input of get_currys_category. 1 credit. Failed calls and refused inputs are not charged; a not-found is charged 1 credit. Allow a client timeout of at least 180 s.",
    {
      country: z.enum(["gb", "ie"]).optional()
        .describe("gb (default; currys.co.uk, GBP) or ie (currys.ie, EUR)."),
    },
    post("categories"),
  );
}
