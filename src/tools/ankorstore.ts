import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ankorstore.ts (Ankorstore, the European wholesale marketplace where independent
// shops buy from brands; the public view a visitor without an account sees). search_ankorstore and
// get_ankorstore_category 5 credits, the rest 1. Rules the backend enforces and zod here does not: product takes url, or
// brand with product; brand takes brand or url. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call. Wholesale prices are not returned (signed-in retailers only).

const SITE =
  "Ankorstore (ankorstore.com, the European wholesale marketplace where independent shops buy from brands; storefronts in English, French, German, Spanish and Italian)";
const BILL = "Failed upstream calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const FIVE = `5 credits. ${BILL} Typically 20-45 s: allow a client timeout of at least 180 s.`;
const PRICES =
  "Wholesale prices are not returned: Ankorstore shows them to signed-in retailers only, so wholesale_price is always null and wholesale_price_visible false. retail_price {amount (major units), amount_cents, currency} is the MSRP Ankorstore lists. margin {label, min, max} is Ankorstore's retail-to-wholesale price ratio band, label as given (2.0_2.5: retail is 2.0 to 2.5 times wholesale; below_1.5 and above_5.0 are open bands). pack_multiplier is the 'Sold by N' order multiple (1: sold by the unit); the MSRP and the multiple are never multiplied.";
const ROW =
  "position, id, name (in the asked language when the brand provides it), original_name, url, images, description (trimmed), product_type, tags, retail_price, wholesale_price, wholesale_price_visible, margin, pack_multiplier, out_of_stock, is_new, sponsored (the site's sponsored tiles, in page order), variants [{id, sku, gtin, options [{name, value}], retail_price, out_of_stock}], brand {id, name, url, country_code, country, lead_time_days {min, max}, rating, reviews_count, opened_countries (ISO codes of the countries the brand ships to), is_open}";
const LISTING = `market {language, country_requested, country (as the page states it), country_matches, currency (as the page states it)}, page, page_size, total (Ankorstore caps it at 10,000), total_pages, has_more, count, products [{${ROW}}], notes. ${PRICES}`;
const BRAND =
  "id, name, url, active, coming_soon, founded (the year the brand gives), on_ankorstore_since, minimum_order {first_order, reorder} ({amount, amount_cents, currency} as the page states them), lead_time_days {min, max}, location {city, region, country, country_code} (no street, postal code or coordinates), opened_countries, made_in, main_category {id, name, url}, product_count, original_language, holiday_mode {enabled, start_date, end_date}, images {logo, square, cover}";

const language = (help: string) => z.enum(["en", "fr", "de", "es", "it"]).optional().describe(help);
const LANG = "Storefront language: en (default), fr, de, es or it. Names, descriptions, tags and category names come back in that language when the brand provides them.";
const LINK_LANG = "Storefront language: en, fr, de, es or it (default: the link's language, else en).";
const country = () =>
  z.enum(["GB", "FR", "DE", "ES", "IT"]).optional().describe(
    "Visitor country the listing is shown for (default: the language's home market: GB for en, FR, DE, ES, IT). Prices follow it (GBP for GB, EUR elsewhere) and only brands that ship there are listed; market.country_matches flags an answer for another market.",
  );
const page = (size: number) => z.number().int().min(1).max(100).optional().describe(`Page, 1-100 (default 1; ${size} products a page, at most 10,000 results).`);

export function registerAnkorstoreTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ankorstore/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_ankorstore",
    `Search the products of ${SITE} by keywords, in one storefront language, for one visitor country (prices and the brands shown follow it), 100 a page. Returns query, ${LISTING} ${FIVE}`,
    {
      query: z.string().min(1).max(200).describe("Keywords, as typed in Ankorstore's search box, e.g. 'candle'."),
      language: language(LANG),
      country: country(),
      page: page(100),
    },
    post("search"),
  );

  server.tool(
    "get_ankorstore_product",
    `One product of ${SITE} by link, or by brand + product slug-id: language, requested, id, name, url, images, description (trimmed), sku, gtin, retail_price, wholesale_price (null), wholesale_price_visible (false), sold_by (the page's 'Sold by ...' line, as written), pack_multiplier, availability (in_stock, out_of_stock, ...), country_of_origin, category, category_url, attributes [{name, value}] (dimensions, weight, volume, ingredients, storage temperature ... as the page lists them), tags, brand_name, brand {${BRAND}}, notes. ${PRICES} Product pages are priced for the storefront's default market (the currency is stated). An unknown or removed product is a charged 404. ${ONE}`,
    {
      url: z.string().min(10).max(2000).optional().describe("An Ankorstore product link (www, fr, de, es or it), e.g. 'https://www.ankorstore.com/brand/small-foot-12652/wasserspielzeug-aufzieh-wal-1010892'. Or send brand + product."),
      brand: z.string().min(3).max(200).optional().describe("The brand's slug-id, as in /brand/<brand>/<product>, e.g. 'small-foot-12652' (with product)."),
      product: z.string().min(3).max(200).optional().describe("The product's slug-id, as in /brand/<brand>/<product> (products[].url in search_ankorstore), e.g. 'wasserspielzeug-aufzieh-wal-1010892'."),
      language: language(LINK_LANG),
    },
    post("product"),
  );

  server.tool(
    "get_ankorstore_brand",
    `One brand's public profile on ${SITE} by slug-id or link: language, requested, ${BRAND}, story (trimmed), notes. The brand's product list is not part of the answer: search_ankorstore returns products with their brand. An unknown brand is a charged 404. ${ONE}`,
    {
      brand: z.string().min(3).max(2000).optional().describe("The brand's slug-id (products[].brand.url ends with it), e.g. 'small-foot-12652', or its Ankorstore link."),
      url: z.string().min(10).max(2000).optional().describe("An Ankorstore brand link, instead of brand."),
      language: language(LINK_LANG),
    },
    post("brand"),
  );

  server.tool(
    "get_ankorstore_categories",
    `The shop tree of ${SITE} in one storefront language, up to 3 levels: language, count, top_level_count, categories [{id, name, path (the input of get_ankorstore_category in the same language; slugs are localized), url, level, parent_id, children [...]}], notes. ${ONE}`,
    {
      language: language(LANG),
    },
    post("categories"),
  );

  server.tool(
    "get_ankorstore_category",
    `The products of one category of ${SITE}, as its page lists them for one visitor country, 99 a page (plus sponsored tiles). Returns category {id, path, url}, ${LISTING} An unknown category is a charged 404. ${FIVE}`,
    {
      category: z.string().min(3).max(400).describe("A category path from get_ankorstore_categories in the same language (slugs are localized), e.g. 'beauty-wellness-1279/fragrance-1281', a /shop/... path or an Ankorstore /shop link."),
      language: language("Storefront language: en, fr, de, es or it (default: the link's language, else en). Use the path get_ankorstore_categories gives for that language."),
      country: country(),
      page: page(99),
    },
    post("category"),
  );
}
