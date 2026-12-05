import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/cdiscount.ts: Cdiscount (cdiscount.com, the French store and marketplace; France
// only, EUR). 2 credits a call; get_cdiscount_offers 5. Rules the backend enforces and zod here does not: product and
// offers take product_id or url; category takes category_id or url; seller takes seller_id or url. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike / recommended prices and
// promotions are returned as shown by Cdiscount; Scavio computes no saving.

export function registerCdiscountTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/cdiscount/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_cdiscount",
    "Search Cdiscount (cdiscount.com, the French store and marketplace; prices in EUR, content in French). Scavio fetches the public Cdiscount page on request. Returns store, country (fr), language (fr), currency (EUR), query, redirected_to (when the site sends a query to a category page), filters, sort (relevance: the site's own order; no other sort is available), page, total, total_pages, has_more, count, filters_applied (every filter the page applied, including a category Cdiscount picks itself for a search), items [{position, product_id, offer_id, name, url, image, price (EUR incl. VAT), price_excl_vat, currency, taxes {eco_participation, private_copy_levy, vat}, strike_price {price, price_excl_vat, label (as shown by Cdiscount: Prix de comparaison, or Prix le + bas sur 30j), type, basis, set_at} (null when none is shown), condition (Neuf, Reconditionné - Excellent état ...), is_new, seller {id (0 = Cdiscount itself), name (the shop name), is_cdiscount, url}, fulfilled_by_cdiscount, cdiscount_a_volonte (Cdiscount's delivery subscription applies), free_shipping_label, other_new_offers, lowest_other_new_price, used_offers, lowest_used_price, rating, review_count, labels (Bon plan, Promo, Plus responsable ...), specs [{name, value}], category_code_path}], facets [{id, name, type, multiple, values [{id (the input of filters), name, count, selected}]}], notes. Filter with facet value ids (condition, sold by Cdiscount or marketplace sellers, delivery options, price bands, brand, rating, deals). 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      query: z.string().min(1).max(100)
        .describe("Keywords (French works best: the store is French). Example: aspirateur dyson."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), about 50 per page."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet value ids from facets[].values[].id (e.g. Vendeur/[*;0] = sold by Cdiscount, A ne pas manquer/\"promo\"), at most 10. Example: [\"Neuf ou occasion/\\\"neuf\\\"\"]."),
    },
    post("search"),
  );

  server.tool(
    "get_cdiscount_product",
    "One Cdiscount product by product_id or link: store, country (fr), language (fr), currency (EUR), product_id, requested_id, id_matches, url, title, brand, ean, mpn, offer_id, price (EUR incl. VAT), price_excl_vat, currency, taxes {eco_participation, private_copy_levy, vat}, strike_price {price, price_excl_vat, label (as shown by Cdiscount: Prix de comparaison, or Prix le + bas sur 30j), type, basis, set_at} (null when none is shown), available, preorder, condition_id, condition, min_quantity, max_quantity, seller {id, name, is_cdiscount, url, rating, rating_count, sales_count} (the page's default offer), fulfilled_by_cdiscount, cdiscount_a_volonte, shipping {free_shipping, label, ships_from, ships_from_department, guaranteed_delivery_label}, offers_summary {total, new, used, lowest_new_price, lowest_used_price}, labels, energy_label {class, scale}, repairability_index, short_description, specs, spec_groups [{group, specs [{name, value}]}], variants {options, items [{product_id, offer_id, options, price, price_excl_vat, url}]}, images, breadcrumb, category_code_path, rating {average, count, recommended_count, histogram, criteria [{criterion, average}]}, reviews (the five the page shows: id, rating, title, text, submitted_at, product_used_since, criteria, syndicated_from, tester_review, sponsored, influencer, helpful_count, not_helpful_count), questions {total, answered, top [{question, submitted_at, helpful_count, answer_count, answers [{text, submitted_at, from_cdiscount, helpful_count, not_helpful_count}]}]}, notes. No reviewer or asker names. An unknown product is a charged 404. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      product_id: z.string().min(2).max(60).optional()
        .describe("A Cdiscount product id (items[].product_id: the end of a product link, f-<department>-<product_id>.html). Example: lego75375."),
      url: z.string().min(10).max(500).optional()
        .describe("A cdiscount.com product link, instead of product_id."),
    },
    post("product"),
  );

  server.tool(
    "get_cdiscount_offers",
    "The offers of one Cdiscount product (Cdiscount and its marketplace sellers) from page 1 of the product page's offers panel, sorted by price from low to high (4 per panel page measured; total counts every offer, has_more when the panel has more pages): store, country (fr), language (fr), currency (EUR), product_id, requested_id, id_matches, title, ean, sort, total, total_pages, has_more, count, offers [{position, offer_id, price (EUR incl. VAT), price_excl_vat, currency, taxes {eco_participation, private_copy_levy, vat}, strike_price {price, price_excl_vat, label (as shown by Cdiscount: Prix de comparaison, or Prix le + bas sur 30j), type, basis, set_at} (null when none is shown), condition, condition_id, seller {id, name, is_cdiscount, url, rating, rating_count, sales_count, ships_from_country}, fulfilled_by_cdiscount, cdiscount_a_volonte, free_shipping_label, min_quantity, delivery [{name, carrier, mode, fee, earliest_date, latest_date, express, shown_as (fastest_free, fastest)}] (for the site's default address), url}], notes. An unknown product is a charged 404. 5 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      product_id: z.string().min(2).max(60).optional()
        .describe("A Cdiscount product id (items[].product_id: the end of a product link, f-<department>-<product_id>.html). Example: lego75375."),
      url: z.string().min(10).max(500).optional()
        .describe("A cdiscount.com product link, instead of product_id."),
    },
    post("offers"),
  );

  server.tool(
    "get_cdiscount_category",
    "One Cdiscount category's products by category_id or link: store, country (fr), language (fr), currency (EUR), category_id, category_url, breadcrumb [{name, url}], filters, sort (relevance: the site's own order; no other sort is available), page, total, total_pages, has_more, count, filters_applied (every filter the page applied, including a category Cdiscount picks itself for a search), items [{position, product_id, offer_id, name, url, image, price (EUR incl. VAT), price_excl_vat, currency, taxes {eco_participation, private_copy_levy, vat}, strike_price {price, price_excl_vat, label (as shown by Cdiscount: Prix de comparaison, or Prix le + bas sur 30j), type, basis, set_at} (null when none is shown), condition (Neuf, Reconditionné - Excellent état ...), is_new, seller {id (0 = Cdiscount itself), name (the shop name), is_cdiscount, url}, fulfilled_by_cdiscount, cdiscount_a_volonte (Cdiscount's delivery subscription applies), free_shipping_label, other_new_offers, lowest_other_new_price, used_offers, lowest_used_price, rating, review_count, labels (Bon plan, Promo, Plus responsable ...), specs [{name, value}], category_code_path}], facets [{id, name, type, multiple, values [{id (the input of filters), name, count, selected}]}], notes. An unknown category is a charged 404. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      category_id: z.union([z.string().min(2).max(14), z.number().int().positive()]).optional()
        .describe("A category id: the digits of a category link's l-<id>.html (e.g. 14404 = smartphones)."),
      url: z.string().min(10).max(500).optional()
        .describe("A cdiscount.com category link (/.../l-<id>.html), instead of category_id."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), about 50 per page."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet value ids from facets[].values[].id (e.g. Vendeur/[*;0] = sold by Cdiscount, A ne pas manquer/\"promo\"), at most 10. Example: [\"Neuf ou occasion/\\\"neuf\\\"\"]."),
    },
    post("category"),
  );

  server.tool(
    "get_cdiscount_seller",
    "One Cdiscount marketplace seller's shop by seller_id or link: store, country (fr), language (fr), currency (EUR), seller_id_requested, id_matches, seller_id, name, logo, url, rating {average, count, histogram}, sales_last_12_months, based_in_department, legal {entity_type (company, sole_trader, unspecified), legal_form, company_name, vat_number, siret, country} (a company's name, VAT number and SIRET; for a sole trader or an unrecognised legal form, just the legal form), listing {sort (best_sellers: the shop's default order), page, total, total_pages, has_more, count, filters, filters_applied, items [{position, product_id, offer_id, name, url, image, price (EUR incl. VAT), price_excl_vat, currency, taxes {eco_participation, private_copy_levy, vat}, strike_price {price, price_excl_vat, label (as shown by Cdiscount: Prix de comparaison, or Prix le + bas sur 30j), type, basis, set_at} (null when none is shown), condition (Neuf, Reconditionné - Excellent état ...), is_new, seller {id (0 = Cdiscount itself), name (the shop name), is_cdiscount, url}, fulfilled_by_cdiscount, cdiscount_a_volonte (Cdiscount's delivery subscription applies), free_shipping_label, other_new_offers, lowest_other_new_price, used_offers, lowest_used_price, rating, review_count, labels (Bon plan, Promo, Plus responsable ...), specs [{name, value}], category_code_path}], facets}, notes. E-mail, phone, addresses and the shop's own terms are never returned. An unknown seller is a charged 404. 2 credits. Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.",
    {
      seller_id: z.union([z.string().min(1).max(9), z.number().int().positive()]).optional()
        .describe("A marketplace seller id (items[].seller.id; 0 is Cdiscount itself, which has no shop page). Example: 296566."),
      url: z.string().min(10).max(500).optional()
        .describe("A seller shop link (/mpv-<seller_id>-<name>.html), instead of seller_id."),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page (1-200), about 50 per page."),
      filters: z.array(z.string().min(3).max(200)).max(10).optional()
        .describe("Facet value ids from facets[].values[].id (e.g. Vendeur/[*;0] = sold by Cdiscount, A ne pas manquer/\"promo\"), at most 10. Example: [\"Neuf ou occasion/\\\"neuf\\\"\"]."),
    },
    post("seller"),
  );
}
