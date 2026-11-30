import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/metro.ts (METRO / Makro, METRO AG's cash-and-carry wholesale online shops across
// Europe: the national shops of 19 countries, one per request). 1 credit on every tool. Rules the backend enforces and
// zod here does not: product and recommendations take article_id or url (one, not both). No zod `.default()`: the MCP
// SDK would post a defaulted field on every call.

const SITE = "METRO / Makro (METRO AG's cash-and-carry wholesale online shops across Europe)";
const BILL = "1 credit. Failed upstream calls and refused inputs are not charged; a not-found is charged.";
const MARKETS =
  "Prices are shown to visitors in nl, es, bg, hu, kz, md, pl, ro, rs and ua, each in its own currency (EUR, HUF, KZT, MDL, PLN, RON, RSD, UAH); fr shows non-food prices only (food prices are for logged-in customers); de, at, hr, cz, it, pt, sk and tr show prices to registered business customers only, so their answers carry the catalog with every price null (price_visible false, price_hidden_reason login_required). Names come in the market's language as the shop writes them.";
const STORE =
  "Prices and availability are per store (one store per request): store_id is the store the shop answered for, store_requested the one asked for; without store_id the shop's default store is used. Makro Spain on 2026-11-30: 7.03 EUR gross at store 00001 (Madrid), 6.79 at 00006 (Tenerife, 0% VAT in the Canary Islands).";
const MARKET_OUT = "country, store_brand (METRO or Makro), locale, currency, prices (shown, non_food_only or login_required)";
const PRICE =
  "price_visible, price_hidden_reason (login_required, login_required_food, not_shown), price (null when hidden) {currency, net, gross, vat_percent, vat_amount, list_net, list_gross (before a promotion), strike_through_net, strike_through_gross, unit_price {net, gross} (per piece of the pack, deposit excluded), deposit {net, gross}, net_without_deposit, gross_without_deposit, price_per_unit {unit, content_units, net, gross} (the shop's comparison price, e.g. per kg), quantity_tiers [{min_quantity, net, gross, discount_fraction}], promotions [{name, value_type (percent_off or net_unit_price), start, end (null = open-ended), tiers [{min_quantity, value}]}], labels [{type, text, start, end}]}";
const BUNDLE = `bundles [{bundle_id, bundle_number, label (the pack as the shop names it, e.g. 4 PAK), name, bundle_size (pieces in the pack), ean, availability (the store's stock status: available, limited, unavailable; no unit counts), ${PRICE}}]`;
const ITEM = `id (variant id), article_id (the input of get_metro_product), variant_number, name, brand, own_brand, food, image, url, categories, availability, ${BUNDLE}`;
const LIST = `${MARKET_OUT}, store_id, store_requested, filters {brand, promotion, own_brand, category}, sort, page, page_size (24), total, total_pages, has_more, count, items [{${ITEM}}], facets {brands [{name, count}], diet_types, certificates, promotion_count, own_brand_count}, result_categories [{name, path, count, children}]`;
const NOT_COVERED = "The shops have no reviews and no search suggestions; stock is a status, not units; leaflets and the METRO Markets marketplace are not covered.";

const COUNTRIES = ["nl", "es", "bg", "hu", "kz", "md", "pl", "ro", "rs", "ua", "fr", "de", "at", "hr", "cz", "it", "pt", "sk", "tr"] as const;

const country = () =>
  z.enum(COUNTRIES).describe(
    "The national shop (required): nl es bg hu kz md pl ro rs ua show prices to visitors, fr non-food only; de at hr cz it pt sk tr are catalog only (every price null).",
  );
const storeIdBase = () => z.union([z.string().min(1).max(5), z.number().int().min(1).max(99999)]);
const storeId = () =>
  storeIdBase().optional().describe("A store number of the market (stores[].store_id of get_metro_stores), e.g. '00001'. Default: the shop's default store. Prices and availability are per store.");
const articleId = () =>
  z.string().min(6).max(20).optional().describe("Article id as the shop writes it (items[].article_id), e.g. 'BTY-X13731'. Send article_id or url.");
const productUrl = () =>
  z.string().min(20).max(600).optional().describe("Or a product link of the market's shop, e.g. 'https://producten.makro.nl/shop/pv/BTY-X13731/0032/0021'.");
const page = () => z.number().int().min(1).max(200).optional().describe("Page, 1-200 (24 products a page); total_pages says how deep the list goes.");
const sort = () => z.enum(["relevance", "price_asc"]).optional().describe("relevance (default) or price_asc (lowest list price first; not offered where prices are login-only).");
const brand = () => z.string().min(1).max(100).optional().describe("One brand, as facets.brands[].name lists it, e.g. 'RIOBA'.");
const ownBrand = () => z.boolean().optional().describe("true: only METRO / Makro own brands (METRO Chef, aro, ...); false: only other brands.");
const promotion = () => z.boolean().optional().describe("true: only articles on promotion at the store.");
const categoryFilter = () => z.string().min(1).max(400).optional().describe("Limit to a category path (categories[].path of get_metro_categories), e.g. 'vers/agf'.");

export function registerMetroTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/metro/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_metro",
    `Search one national shop of ${SITE} at one store, with filters, sort and paging. ${MARKETS} ${STORE} Returns query, ${LIST}. A search with no match answers 200 with total 0. ${NOT_COVERED} ${BILL}`,
    {
      query: z.string().min(1).max(200).describe("Search text; the market's language works best, e.g. 'koffie' (nl), 'cafe' (es), 'kawa' (pl)."),
      country: country(),
      store_id: storeId(),
      page: page(),
      sort: sort(),
      brand: brand(),
      promotion: promotion(),
      own_brand: ownBrand(),
      category: categoryFilter(),
    },
    post("search"),
  );

  server.tool(
    "get_metro_product",
    `One article of ${SITE} in full at one store, by article id or link. ${MARKETS} ${STORE} Returns ${MARKET_OUT}, store_id, store_requested, requested, article_id, name, brand, own_brand, food, url, categories, details (the shop's spec bullets), features [{type, label, value, values [{label, value, unit, qualifier}]}] (ingredients, allergens with qualifier, storage, manufacturer), characteristics [{name, value, unit}], nutrition {columns, rows}, images, documents [{title, url}], variant_count, variants [{variant_id, variant_number, name, image, url, availability, categories, bundles (as in search_metro, plus eans, article_number, packaging_type, weight_article, net_content, base_content, gross_weight, dimensions, deposit_article, warranty_months)}]. An article the shop does not have at the store is a charged 404. ${BILL}`,
    {
      article_id: articleId(),
      url: productUrl(),
      country: country(),
      store_id: storeId(),
    },
    post("product"),
  );

  server.tool(
    "get_metro_category",
    `One category's products on ${SITE} by path or link, at one store, with filters, sort and paging. ${MARKETS} ${STORE} Returns url, ${LIST}. A path the shop does not have is a charged 404. ${BILL}`,
    {
      category: z.string().min(1).max(400).describe("A category path (categories[].path of get_metro_categories), e.g. 'vers/agf' (nl) or 'frescos/carne' (es), or a category link of the market's shop."),
      country: country(),
      store_id: storeId(),
      page: page(),
      sort: sort(),
      brand: brand(),
      promotion: promotion(),
      own_brand: ownBrand(),
    },
    post("category"),
  );

  server.tool(
    "get_metro_categories",
    `The category tree of one national shop of ${SITE} for one store: ${MARKET_OUT}, store_id, depth, count, node_count, categories [{id, name, path (the input of get_metro_category and of the category filter), children}]. ${BILL}`,
    {
      country: country(),
      store_id: storeId(),
      depth: z.number().int().min(1).max(6).optional().describe("Levels to return, 1-6 (default 3; 6 is the whole tree, about 200 KB in nl)."),
    },
    post("categories"),
  );

  server.tool(
    "get_metro_deals",
    `The articles on promotion at one store of ${SITE}, with the promotion detail per pack (promotions, quantity_tiers, labels, strike-through prices). ${MARKETS} Where the market's prices are login-only the list comes back with every price and promotion detail null. ${STORE} Returns ${LIST}. ${BILL}`,
    {
      country: country(),
      store_id: storeId(),
      page: page(),
      sort: sort(),
      brand: brand(),
      own_brand: ownBrand(),
      category: categoryFilter(),
    },
    post("deals"),
  );

  server.tool(
    "get_metro_stores",
    `Every store of one national shop of ${SITE} (e.g. 37 in es, 102 in de): ${MARKET_OUT}, count, stores [{store_id (the input of store_id everywhere), city, phone, email (the store's business contacts), hours [{day, open, close, closed_from, closed_to}], store_page}]. The street address of a store is in get_metro_store. ${BILL}`,
    {
      country: country(),
    },
    post("stores"),
  );

  server.tool(
    "get_metro_store",
    `One store of ${SITE} by number: ${MARKET_OUT}, store_id, country_code, name, address {street, house_number, postcode, city, district, province, country}, timezone, contact {phone, email, website} (the store's business contact block), city, phone, email, hours, store_page. A store number the market does not have is a charged 404. ${BILL}`,
    {
      country: country(),
      store_id: storeIdBase().describe("A store number of the market (stores[].store_id of get_metro_stores), e.g. '00001'."),
    },
    post("store"),
  );

  server.tool(
    "get_metro_recommendations",
    `The shop's "frequently bought together" articles for one article of ${SITE} at one store (up to 6). ${MARKETS} Returns ${MARKET_OUT}, store_id, store_requested, article_id, variant_number, bundle_number, count, items [{article_id, variant_id, name, brand, own_brand, food, image, url, categories, bundles [{bundle_id, bundle_number, label, name, article_number, availability, price_visible, price_hidden_reason, price}]}]. ${BILL}`,
    {
      article_id: articleId(),
      url: productUrl(),
      country: country(),
      store_id: storeId(),
      bundle: z.string().length(4).optional().describe("A pack of the article (bundles[].bundle_number), e.g. '0021'. Default: its first pack."),
    },
    post("recommendations"),
  );
}
