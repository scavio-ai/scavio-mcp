import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/alibaba.ts (Alibaba.com, the global B2B marketplace where buyers source from
// manufacturers and wholesale suppliers; one global catalogue shown in 16 display languages and 10 display currencies).
// 1 credit on every tool. Rules the backend enforces and zod here does not: product takes exactly one of product_id or
// url, and shipping and related take exactly one of product_id or url, buying-request exactly one of buying_request_id or
// url. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "Alibaba.com (the global B2B marketplace where buyers source from manufacturers and wholesale suppliers). Prices are the suppliers' wholesale quotes (unit prices, FOB unless stated), set in USD and shown in the display currency.";
const BILL =
  "1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged. Usually 1-15 s; allow a client timeout of at least 180 s.";
const NOT_COVERED = "Not covered: review text, top-ranking and deals pages, and image search.";
const SUPPLIER_BRIEF =
  "supplier {company_name, company_id, country, years, verified, verified_pro, verified_by, certifications, rating (the supplier's store rating), review_count, subdomain, shop_host, url}";

const LANGUAGES = ["en", "es", "fr", "de", "pt", "it", "ru", "ja", "ko", "ar", "tr", "vi", "th", "id", "he", "nl"] as const;
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "BRL", "INR", "JPY", "KRW", "MXN"] as const;

const language = () =>
  z.enum(LANGUAGES).optional()
    .describe("Display language (default en): the same listings, translated by Alibaba.com (titles, spec names, units).");
const currency = () =>
  z.enum(CURRENCIES).optional()
    .describe("Display currency (default USD). Suppliers set prices in USD; the site converts them for display.");
const page = (size: number) =>
  z.number().int().min(1).max(100).optional().describe(`Results page, 1-100 (${size} a page); total_pages says how deep the list goes.`);
const query = () =>
  z.string().min(1).max(120).describe("Search words (letters, digits, spaces and - ' & + .), e.g. 'led strip lights'.");
const supplierCountry = () =>
  z.string().length(2).optional()
    .describe("Supplier location, a two-letter country code (CN, IN, VN, US, ...; facets.supplier_countries lists them with counts).");
const supplier = () =>
  z.string().min(1).max(300)
    .describe("The supplier's shop: its shop_host (supplier.shop_host from search, product, category or suppliers, e.g. 'chishuo.en.alibaba.com'), its shop name (supplier.subdomain, e.g. 'chishuo') or a link on the shop.");

export function registerAlibabaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/alibaba/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_alibaba",
    `Search products on ${SITE} 48 a page, with sort and the site's filters (supplier country, Trade Assurance, Verified Supplier, unit price range, highest MOQ, category, supplier rating, samples, guaranteed delivery date). Returns query, language, currency, sort, filters, page, page_size, total, total_pages, has_more, count, items [{product_id (the input of get_alibaba_product), title, url, image, price {min, max, text} (the unit price or range as shown), price_text, promo_price, discount, moq {quantity, unit, text}, sponsored (an advertised result), sold {count, text}, delivery_estimate, customizable, certifications, ${SUPPLIER_BRIEF}}], facets {categories [{id, name, count}], supplier_countries [{code, name, count}], delivery_by [{id, label}]}. A search with no match answers with total 0. ${NOT_COVERED} ${BILL}`,
    {
      query: query(),
      language: language(),
      currency: currency(),
      page: page(48),
      sort: z.enum(["relevance", "orders", "response_rate"]).optional()
        .describe("relevance (default), orders (most ordered in the last 180 days) or response_rate (the supplier's response rate)."),
      supplier_country: supplierCountry(),
      trade_assurance: z.boolean().optional().describe("true: only suppliers offering Trade Assurance."),
      verified_supplier: z.boolean().optional().describe("true: only Verified Suppliers (credentials inspected by a third-party company)."),
      price_min: z.number().min(0).optional().describe("Lowest unit price, in the display currency."),
      price_max: z.number().min(0).optional().describe("Highest unit price, in the display currency."),
      moq_max: z.number().int().min(1).optional().describe("Highest minimum order quantity."),
      category_id: z.string().min(1).max(40).optional().describe("Limit to a category (facets.categories[].id or a category's category_id), e.g. '39'."),
      min_review_score: z.union([z.literal(4), z.literal(4.5), z.literal(5)]).optional().describe("Lowest supplier store rating: 4, 4.5 or 5."),
      sample_available: z.boolean().optional().describe("true: only products offered as a sample order (paid samples)."),
      delivery_by: z.number().int().min(1).max(31).optional()
        .describe("Guaranteed delivery by a date: an id from facets.delivery_by (the day of the month in its label)."),
    },
    post("search"),
  );

  server.tool(
    "get_alibaba_product",
    `One product of ${SITE} in full, by product id or link: language, currency, url, product_id, title, category_id, category_path [{name, category_id}], trade_price_type (e.g. FOB), unit, unit_plural, moq, order_multiple (the quantity must be a multiple of it; 1 = any), price {type (tiers or range), tiers [{min_quantity, max_quantity (null = and above), unit_price, unit_price_usd, promo_unit_price, promo_unit_price_usd, text, promo_text}], range {min, max, min_usd, max_usd, text}}, lead_times [{min_quantity, max_quantity, days}] (lead time per quantity band), sample {price_min, price_max, text, max_quantity, unit, free}, variants {attributes [{name, values [{name, image}]}], sku_count, skus [{sku_id, attributes, stock [{ships_from, units, unlimited}], sample_price, sample_price_usd}]}, key_specs, specs [{name, value}], media {images, videos}, ships_from [{code, name}], sold {count, text}, rating {scope (product or store), average, review_count}, certifications [{name, type, valid, holder}], logistics {unit_size, unit_weight}, supplier {company_name, company_id, country, years, business_type, business_type_verified, verified, trade_assurance, gold_plus, employees, response_time, on_time_delivery_rate, online_revenue, main_markets, orders_6_months, order_amount_6_months, rating {average, review_count, dimensions [{type, average}]}, subdomain, shop_host, url}. Every *_usd field is the supplier's USD price whatever the display currency. A product the site does not have (or no longer lists) is a charged 404. ${BILL}`,
    {
      product_id: z.string().min(1).max(30).optional().describe("The product's numeric id (items[].product_id), e.g. '1601315292887'. Send this or url."),
      url: z.string().min(20).max(600).optional().describe("Or a product link on alibaba.com (any language host), instead of product_id."),
      language: language(),
      currency: currency(),
    },
    post("product"),
  );

  server.tool(
    "search_alibaba_suppliers",
    `Search suppliers (manufacturers and trading companies) on ${SITE} 20 a page: query, supplier_country, currency, page, page_size, total, total_pages, has_more, count, suppliers [{company_name, company_id, subdomain, shop_host (the input of get_alibaba_supplier), url, years, verified, verified_pro, rating, review_count, response_time, online_revenue, main_products, floor_area, staff, capabilities, products [{product_id, url, image, price {min, max, text}, price_text, moq, unit}]}]. ${BILL}`,
    {
      query: query(),
      page: page(20),
      supplier_country: supplierCountry(),
    },
    post("suppliers"),
  );

  server.tool(
    "get_alibaba_supplier",
    `One supplier's company profile on ${SITE} By shop name or link: subdomain, shop_host, url, company_name, company_id, country, location, business_type, business_type_verified, years_on_platform, verified, verified_by, onsite_checked, trade_assurance, gold_supplier, rating, review_count, main_products, ranking, highlights, verified_staff, performance (the last 12 months against the industry average: rating, years, top_buyers_served, online_revenue, response_time, on_time_dispatch_rate, average_dispatch_time, dispute_rate, reorder_rate; each {value, industry_average}), main_markets [{name, share}], trade [{label, value}], capabilities [{group, items [{label, value}]}], facts [{label, value}], certifications [{name, type, valid}], company {established_year, employees, annual_revenue, response_rate, response_time, orders_6_months, rating {average, dimensions}} (a shop shows either the performance block or the company block; the other is empty). Business data; no contact person is returned. An unknown shop name is a charged 404. ${NOT_COVERED} ${BILL}`,
    {
      supplier: supplier(),
    },
    post("supplier"),
  );

  server.tool(
    "get_alibaba_supplier_products",
    `One supplier's product list on ${SITE} Most recently updated first, 16 a page, by shop name or link: supplier {subdomain, shop_host, url, company_name, country, verified, trade_assurance}, currency (as the shop page shows it; null when its mark is ambiguous), page, page_size, total, total_pages, has_more, count, items [{product_id, title, url, image, price {min, max, text}, price_text, unit, moq {quantity, unit, text}, sold_180_days, orders, ready_to_ship, certifications}], groups [{id, name, children}] (the shop's own product groups). An unknown shop name is a charged 404. ${BILL}`,
    {
      supplier: supplier(),
      page: page(16),
    },
    post("supplier-products"),
  );

  server.tool(
    "get_alibaba_category",
    `One category's products on ${SITE} 40 a page, with its subcategories and breadcrumb: category_id, category (slug_id), name, url, breadcrumb [{name, category, category_id, url}], subcategories [{name, category, category_id, url}] (walk them for the tree), currency (always USD: category pages are shown in USD only), page, page_size, total, total_pages, has_more, count, items [{product_id, title, url, image, price {min, max, text}, promo_price, discount_percent, moq {quantity, unit, text}, sold {count, text}, supplier {company_name, country, years, trade_assurance, rating, review_count, subdomain, shop_host, url}}]. A category the site does not have is a charged 404. ${BILL}`,
    {
      category: z.string().min(1).max(400)
        .describe("A category: its slug_id ('Lights-Lighting_39', as subcategories[].category and breadcrumb[].category give it), its numeric id ('39') or a category link."),
      page: page(40),
    },
    post("category"),
  );

  server.tool(
    "get_alibaba_search_suggestions",
    `The search suggestions Alibaba.com offers for the start of a query: query, count, suggestions (up to 10 search phrases). ${BILL}`,
    {
      query: z.string().min(1).max(100).describe("The start of a search (a word or two), e.g. 'led str'."),
    },
    post("suggestions"),
  );

  server.tool(
    "search_alibaba_buying_requests",
    `Search the open buying requests (RFQs, Request for Quotation) buyers post on ${SITE} 20 a page, newest or most relevant first: query, country, posted_within, sort, page, page_size (20), total, total_pages (up to 100), has_more, count, items [{buying_request_id (the input of get_alibaba_buying_request), rfq_number, title, description_snippet, image, quantity {value, unit}, delivery_country, posted (as the site shows it, e.g. '17 hours before'), quotes_left (quotes the buyer still accepts), has_attachments, buyer_badges (the site's labels: email_confirmed, experienced_buyer, completed_order_via_rfq, typically_replies, ...), url}]. The buyer's name and profile are never returned; phone numbers and emails typed into a request are removed. A search with no match answers with count 0. ${BILL}`,
    {
      query: z.string().min(1).max(120).optional()
        .describe("Search words, e.g. 'led strip lights'. Omit to list all open buying requests."),
      page: page(20),
      country: z.string().length(2).optional()
        .describe("The buyer's delivery country, a two-letter country code (US, GB, DE, ...)."),
      posted_within: z.enum(["1h", "3h", "12h", "24h", "3d", "7d"]).optional()
        .describe("Only requests posted within the last 1h, 3h, 12h, 24h, 3d or 7d."),
      sort: z.enum(["relevance", "newest"]).optional().describe("relevance (default) or newest."),
    },
    post("buying-requests"),
  );

  server.tool(
    "get_alibaba_buying_request",
    `One buying request (RFQ) on ${SITE} in full, by id or link: buying_request_id, rfq_number, url, title, category_path [{name, category_id}], quantity {value, unit}, ship_to (country name), posted_date (YYYY-MM-DD), posted_timezone (as the site states it), quotes_left, quotes_received, specifications [{name, value}] (the request's fields as the buyer filled them), details (the buyer's full description), attachment_count (the attachments themselves are not returned). The buyer's name and profile are never returned; phone numbers and emails typed into the request are removed. A request that is missing or closed is a charged 404. ${BILL}`,
    {
      buying_request_id: z.string().min(40).max(120).optional()
        .describe("The request's id (items[].buying_request_id from search_alibaba_buying_requests, starts with ID1). Send this or url."),
      url: z.string().min(40).max(500).optional()
        .describe("Or the request's link (sourcing.alibaba.com/rfq_detail.htm?p=...), instead of buying_request_id."),
    },
    post("buying-request"),
  );

  server.tool(
    "get_alibaba_shipping",
    `The shipping line a US buyer sees on one product of ${SITE} By product id or link: product_id, url, currency (USD), ship_to (US), method (e.g. Standard or ocean freight), fee (as shown, e.g. FREE shipping), free_shipping, delivery (as shown, e.g. a guaranteed date range or an estimated transit time), delivery_type (guaranteed or transit_time), freight_rate_only (true when the site shows its general sea-freight rate per kg instead of a price for this product). US delivery only. A product the site does not have is a charged 404. ${BILL}`,
    {
      product_id: z.string().min(1).max(30).optional().describe("The product's numeric id (items[].product_id), e.g. '1601315292887'. Send this or url."),
      url: z.string().min(20).max(600).optional().describe("Or a product link on alibaba.com, instead of product_id."),
    },
    post("shipping"),
  );

  server.tool(
    "get_alibaba_related_products",
    `The recommended products shown on one product page of ${SITE} About 100, by product id or link: product_id, url, currency (USD), count, items [{title, image, price {min, max, text}, moq, badge (e.g. Easy Return)}]. The site shows them without a product id or link, so none is returned; search by title to open one. A product the site does not have is a charged 404. ${BILL}`,
    {
      product_id: z.string().min(1).max(30).optional().describe("The product's numeric id (items[].product_id), e.g. '1601315292887'. Send this or url."),
      url: z.string().min(20).max(600).optional().describe("Or a product link on alibaba.com, instead of product_id."),
    },
    post("related"),
  );
}
