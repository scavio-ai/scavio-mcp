import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/shopify.ts: any store built on Shopify, read by its domain (the store's own
// currency and markets). 1 credit per tool. Rules the backend enforces and zod here does not: domain must be a bare
// public hostname (IP addresses, localhost, internal names, paths, ports refused: 400, not charged); product needs one
// of handle or url; recommendations needs one of product_id or handle; page * limit stays within 25,000. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Not affiliated with Shopify: Shopify is named
// only as the platform the store is built on.

const COLLECTION_SORTS = ["manual", "best-selling", "title-ascending", "title-descending", "price-ascending", "price-descending", "created-ascending", "created-descending"] as const;
const SEARCH_SORTS = ["relevance", "price-ascending", "price-descending", "title-ascending", "title-descending", "created-ascending", "created-descending"] as const;
const MAX_LIMIT = 250;
const PAGE_LIMIT_CAP = 25_000;
const MAX_PAGE_HTML = 100;
const SUGGEST_MAX = 10;
const RECOMMENDATIONS_MAX = 10;

const BILL =
  "1 credit. Refused inputs and failed calls are not charged; a store that is not on Shopify (400 not_shopify_store), a password-protected store (403), a not-found (404) or a part of the store that cannot be read (422) is charged.";
const SLOW = "Allow a client timeout of at least 180 s.";
const SITE = "Any store built on Shopify, by its domain; each store's own terms apply. Not affiliated with Shopify.";
const MARKET =
  "market {requested_country, country (the market the store answered, when it says), currency (the currency the answer is priced in)}";
const MARKET_NOTE =
  "Without country: what a visitor from the United States sees. A store that does not sell to the requested country as a separate market silently answers its primary market: market.currency says what you got.";
const PRICES = "Prices and compare-at prices as shown by the store; availability true / false only (no stock counts).";
const ROW =
  "position, id, handle, title, vendor, product_type, tags, url, available, currency, price_min, price_max, compare_at_price_min, compare_at_price_max, published_at, created_at, updated_at, image, image_count, options [{name, values}], variant_count, variants [{id, title, options, sku, available, price, compare_at_price, grams, requires_shipping, taxable}]";
const PAGE_ROW = "position, product_id, variant_id, handle, title, variant_title, vendor, product_type, sku, price, currency, image, url";

const domain = z.string().min(1).max(300)
  .describe("The store's domain, bare: example.com or shop.example.com (e.g. www.leatherman.com); a leading https:// and a trailing / are accepted. No path, query, port or user; IP addresses, localhost and internal names are refused (400, not charged).");
const country = z.string().length(2).optional()
  .describe("Two-letter country code (ISO 3166-1 alpha-2, e.g. GB, CA) to price for, when the store sells to that country as a separate market. Default: what a US visitor sees.");
const page = z.number().int().min(1).max(PAGE_LIMIT_CAP).optional()
  .describe(`Page, 1-based. page * limit must stay within ${PAGE_LIMIT_CAP.toLocaleString("en-US")}.`);
const limit = z.number().int().min(1).max(MAX_LIMIT).optional()
  .describe(`Rows per page, 1-${MAX_LIMIT} (default 50).`);
const handle = z.string().min(1).max(255);

export function registerShopifyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/shopify/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_shopify_store",
    `The identity of a store built on Shopify, by its domain: domain, store {shop_id, name, domain, url, description, city, province, country, currency (primary), ships_to_countries, published_products {count, label, capped} (large catalogs are reported as 25000+), published_collections_count}, catalog_readable, ${MARKET}, notes. ${MARKET_NOTE} ${SITE} ${BILL}`,
    { domain, country },
    post("store"),
  );

  server.tool(
    "get_shopify_products",
    `A Shopify store's catalog, newest published first, up to ${MAX_LIMIT} per page: domain, ${MARKET}, page, limit, count, has_more, products [{${ROW}}], notes. The store lists its newest 25,000 products at most (page * limit above 25,000 is refused before any call). ${PRICES} ${MARKET_NOTE} ${SITE} ${BILL}`,
    { domain, page, limit, country },
    post("products"),
  );

  server.tool(
    "get_shopify_product",
    `One product of a Shopify store by handle or product link: domain, requested_handle, ${MARKET}, product {id, handle, title, url, vendor, product_type, tags, description (plain text), available, currency, price_min, price_max, compare_at_price_min, compare_at_price_max, created_at, published_at, updated_at, options, images [{src, width, height, alt}], variant_count, variants [{id, title, options, sku, barcode, available, price, compare_at_price, currency, weight, weight_unit, grams, requires_shipping, taxable, quantity_rule, image_id}], requires_selling_plan, selling_plan_groups [{name, plans}]}, notes. available is null when the store does not show it on this answer (a note says so). An unknown handle is a charged 404. ${PRICES} ${MARKET_NOTE} ${SITE} ${BILL}`,
    {
      domain,
      handle: handle.optional()
        .describe("The product's handle, as in its link (/products/<handle>), e.g. curl. Send handle or url."),
      url: z.string().min(1).max(600).optional().describe("A product link on the same store, instead of handle."),
      country,
    },
    post("product"),
  );

  server.tool(
    "get_shopify_collections",
    `A Shopify store's published collections, up to ${MAX_LIMIT} per page: domain, page, limit, count, has_more, collections [{position, id, handle (the input of get_shopify_collection_products), title, url, description, products_count (the store's own figure: it can be higher than what the collection lists), published_at, updated_at, image}], notes. ${SITE} ${BILL}`,
    { domain, page, limit },
    post("collections"),
  );

  server.tool(
    "get_shopify_collection_products",
    `One collection's products in a Shopify store, by collection handle. Without sort: the collection's default order, up to ${MAX_LIMIT} per page, full rows [{${ROW}}]. With sort (${COLLECTION_SORTS.join(", ")}): the store's own collection page in that order, one row per product [{${PAGE_ROW}}], the number per page set by the store's theme (often 16 to 24). Returns domain, handle, collection, order, page, count, has_more, ${MARKET}, products, notes. An unknown collection is a charged 404; a store whose storefront is a custom (headless) site answers sorted pages with a charged 422. ${PRICES} ${MARKET_NOTE} ${SITE} ${BILL} ${SLOW}`,
    {
      domain,
      handle: handle.describe("The collection's handle (collections[].handle of get_shopify_collections, or /collections/<handle> in its link), e.g. multi-tools."),
      sort: z.enum(COLLECTION_SORTS).optional()
        .describe(`Order: ${COLLECTION_SORTS.join(", ")}. Without sort: the collection's default order with limit per page.`),
      page: z.number().int().min(1).max(PAGE_LIMIT_CAP).optional()
        .describe(`Page, 1-based. Without sort page * limit must stay within ${PAGE_LIMIT_CAP.toLocaleString("en-US")}; with sort, 1-${MAX_PAGE_HTML}.`),
      limit: z.number().int().min(1).max(MAX_LIMIT).optional()
        .describe(`Rows per page without sort, 1-${MAX_LIMIT} (default 50). With sort the store's own page size applies.`),
      country,
    },
    post("collection-products"),
  );

  server.tool(
    "search_shopify",
    `A Shopify store's own product search, by keywords, with sort, available_only and a price range in the store's currency: domain, query, page, sort, filters, count, has_more, ${MARKET}, products [{${PAGE_ROW}}], notes. The number per page is set by the store's theme (often 16 to 24); stores show no total, and a search reaches about the first 1,000 results (page up to ${MAX_PAGE_HTML}). A store whose storefront is a custom (headless) site answers a charged 422. ${PRICES} ${MARKET_NOTE} ${SITE} ${BILL} ${SLOW}`,
    {
      domain,
      query: z.string().min(1).max(200).describe("Keywords, as typed in the store's search box, e.g. knife."),
      page: z.number().int().min(1).max(MAX_PAGE_HTML).optional()
        .describe(`Page, 1-${MAX_PAGE_HTML}; the number per page is the store's own.`),
      sort: z.enum(SEARCH_SORTS).optional().describe(`Order: ${SEARCH_SORTS.join(", ")} (default relevance).`),
      available_only: z.boolean().optional().describe("true: only products the store shows as available."),
      price_min: z.number().min(0).max(10_000_000).optional().describe("Lowest price, in the store's currency."),
      price_max: z.number().min(0).max(10_000_000).optional().describe("Highest price, in the store's currency."),
      country,
    },
    post("search"),
  );

  server.tool(
    "get_shopify_suggestions",
    `The search-box suggestions a Shopify store shows for the start of a search, up to ${SUGGEST_MAX} per type, no paging: domain, query, limit, ${MARKET}, count, products [{position, id, handle, title, vendor, product_type, available, price, price_min, price_max, compare_at_price_min, compare_at_price_max, image, url}], collections [{position, id, handle, title, url}], queries [{position, text}], notes. ${PRICES} ${SITE} ${BILL}`,
    {
      domain,
      query: z.string().min(1).max(100).describe("The start of a search, as typed, e.g. knife."),
      limit: z.number().int().min(1).max(SUGGEST_MAX).optional()
        .describe(`Suggestions per type, 1-${SUGGEST_MAX} (default ${SUGGEST_MAX}).`),
      country,
    },
    post("suggestions"),
  );

  server.tool(
    "get_shopify_recommendations",
    `The products a Shopify store recommends with one product (its "you may also like"), up to ${RECOMMENDATIONS_MAX}, by product_id or handle: domain, product_id, handle, ${MARKET}, count, products [{position, id, handle, title, vendor, product_type, available, currency, price, price_min, price_max, compare_at_price, image, url, variant_count}], notes. ${PRICES} ${SITE} ${BILL}`,
    {
      domain,
      product_id: z.union([z.string().min(1).max(20), z.number().int().positive()]).optional()
        .describe("The product's numeric id (products[].id or product.id), e.g. 7818495262813. Send product_id or handle."),
      handle: handle.optional().describe("The product's handle, instead of product_id."),
      limit: z.number().int().min(1).max(RECOMMENDATIONS_MAX).optional()
        .describe(`Products, 1-${RECOMMENDATIONS_MAX} (default ${RECOMMENDATIONS_MAX}).`),
      country,
    },
    post("recommendations"),
  );
}
