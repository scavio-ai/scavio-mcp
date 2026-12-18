import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/shoppersdrugmart.ts: Shoppers Drug Mart (shoppersdrugmart.ca), the Canadian retail
// and drugstore chain. One site, the English site, prices in Canadian dollars as shown with no store chosen; no country
// or language param. Three tools, 2 credits each. Rules the backend enforces and zod here does not: query needs a letter
// or digit; filters takes at most 8 facets and a request at most 20 filter values in all (brand, deals, in_stock and
// filters together); category is a category id (3 to 8 digits), a brand code or a listing link on shoppersdrugmart.ca
// ending in /c/<code>; product takes exactly one of code or url, and a product link carries its variantCode (as the
// site's own links do) unless its code is BB_<item code>. An unknown category or product is a charged 404. One backend
// time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "Shoppers Drug Mart (shoppersdrugmart.ca), the Canadian retail and drugstore chain";
const MARKET =
  "Canada only: Shoppers Drug Mart's English site, prices in Canadian dollars as shown on Shoppers Drug Mart, with no store chosen.";
const PRICES =
  "Prices are as shown on Shoppers Drug Mart: price is the price shown, price_text the price as written (a range on items with several sizes), was_price the higher price shown beside it and valued_at_text the set value written on gift sets; savings are never computed.";
const OFFERS =
  "deal is the offer label shown on the item ({type, text}, e.g. gift_with_purchase / Gift With Purchase, or sale); pc_optimum_offer is the PC Optimum text the item shows (a bonus points figure or PC Optimum Offer), as written.";
const STOCK =
  "in_stock_online is false when the item shows as out of stock online; stock_badge and stock_text are the page's own wording. Store stock is not part of any answer.";
const RATINGS =
  "rating and review_count are Shoppers Drug Mart's own figures; review text and reviewer details are never returned.";
const TIME = "Usually 2 to 6 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "2 credits per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Shoppers Drug Mart.";
const ROW =
  "position, code, product_code, url, name, brand, image, price, price_text, was_price, valued_at_text, tax_note, deal {type, text}, pc_optimum_offer, badge, in_stock_online, stock_badge, stock_text, has_variants, package_sizing, unit, max_order_quantity, rating, review_count, sponsored";
const LISTING_RETURNS =
  "filters, sort, sort_applied, page, page_size, total, page_count, has_more, url, count, sponsored_count, items [{" +
  ROW +
  "}], facets [{facet, name, multi_select, values [{value, name, count, selected}]}], applied_filters, notes";
const LISTING =
  "36 results a page, pages 1 to 200, with the result count as shown (total; Shoppers Drug Mart's search counts about 500 results at most, so a total near 500 means at least that many) and the page count. items come in the order Shoppers Drug Mart shows them, sponsored items (sponsored true) among them as on the page. code is the item code to send to get_shoppersdrugmart_product. facets carry the facet codes and values to send back in filters (brand values also as brand, promotions as deals), with Shoppers Drug Mart's own counts; filters and applied_filters are the facet code -> values sent and the ones the page shows as applied, and a value the page does not show as applied gets a note. sort_applied is the order the page applied. A page past the last answers an empty list with a note.";

const SORTS = ["relevance", "price_low_to_high", "price_high_to_low", "newest", "top_rated"] as const;
const DEALS = ["sale", "clearance", "gift_with_purchase", "purchase_with_purchase", "pc_optimum_offer"] as const;

const value = z.string().min(1).max(100);
const values = z.union([value, z.array(value).min(1).max(20)]);

const listingShape = {
  brand: values.optional()
    .describe("One brand or a list (any of them), as facets brandName lists them, e.g. SDM_CERAVE or [\"SDM_CERAVE\", \"SDM_DOVE\"]."),
  deals: z.union([z.enum(DEALS), z.array(z.enum(DEALS)).min(1).max(5)]).optional()
    .describe("Shoppers Drug Mart's Promotions filter, one or a list (any of them): sale, clearance, gift_with_purchase, purchase_with_purchase, pc_optimum_offer."),
  in_stock: z.boolean().optional()
    .describe("true: Shoppers Drug Mart's Show In Stock filter (items in stock online)."),
  filters: z.record(z.string().min(1).max(40), values).optional()
    .describe("Facet filters: facet code -> one value or a list (any of them), with codes and values as facets lists them, e.g. {\"price\": \"under25\"}, {\"preferences\": \"SULFATE_FREE\"} or {\"shopByCollection\": \"Thoughtful Choices\"} (values with spaces as plain text). Facets differ by page (brands, promotions, price bands, curated sets, Shop Canadian, concern, skin and hair type, preferences, ratings, in stock). Up to 8 facets; several facets narrow together."),
  sort: z.enum(SORTS).optional()
    .describe("relevance (default, Shoppers Drug Mart's own order), price_low_to_high, price_high_to_low, newest or top_rated."),
  page: z.number().int().min(1).max(200).optional()
    .describe("Page, 1-200 (default 1), 36 results a page."),
};

export function registerShoppersDrugMartTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/shoppersdrugmart/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_shoppersdrugmart",
    `Products on ${SITE}, for the words typed, with the page's filters (brands, promotions such as Sale, Clearance, Gift with Purchase and PC Optimum Offer, price bands, curated sets, Shop Canadian, concern, skin and hair type, preferences, ratings, in stock) and its sorts (relevance, price low to high, price high to low, newest, top rated): ${LISTING} ${MARKET} Returns site, country, language, currency, query, headline, redirect, ${LISTING_RETURNS}. headline is the result line the page shows. A few words are answered with one of Shoppers Drug Mart's own pages instead of a product list: redirect is then that page's link, with a note. Shoppers Drug Mart's search ranks every item by how well it matches; the last results can match the words loosely. ${PRICES} ${OFFERS} ${STOCK} ${RATINGS} Not offered: stores and store stock, the flyer, search suggestions, review text. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into Shoppers Drug Mart's search box, e.g. shampoo or sunscreen."),
      ...listingShape,
    },
    post("search"),
  );

  server.tool(
    "get_shoppersdrugmart_category",
    `The products of one category, brand or curated list page on ${SITE} (e.g. Skin Care, CeraVe), with the same filters, sorts and paging as search_shoppersdrugmart, plus the page's name, breadcrumbs, parent and sub-categories: ${LISTING} ${MARKET} Returns site, country, language, currency, category, name, category_id, breadcrumbs [{name, category, url}], parent {name, category, url}, subcategories [{name, category, url}], ${LISTING_RETURNS}. category is the code asked for and name the page's heading; subcategories are the page's own sub-categories (send one's category or url back as category), breadcrumbs and parent its place in the menu. ${PRICES} ${OFFERS} ${STOCK} ${RATINGS} A category Shoppers Drug Mart does not have is a charged 404. Not offered: stores and store stock, the flyer, review text. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.union([z.string().min(1).max(1000), z.number().int().positive().max(99999999)])
        .describe("A category id, e.g. 57129 (Skin Care); a brand code, e.g. CERAVE; or a category, brand or curated list link on shoppersdrugmart.ca ending in /c/<code>. A category answer's subcategories[].category or url and a product answer's brand_url work too."),
      ...listingShape,
    },
    post("category"),
  );

  server.tool(
    "get_shoppersdrugmart_product",
    `One product on ${SITE} by its item code or link: name, brand, item code and UPC, price, regular price, was price, sale price with its end date as shown, tax note, online availability and online stock level, the most one order can hold, badges as shown (e.g. Prepared in Canada, Luxury), PC Optimum base and bonus points with the offers and their dates as shown, rating and review count, size, description, features, ingredients and images. ${MARKET} Returns site, country, language, currency, requested, code, product_code, upc, url, name, brand, brand_url, price, price_text, regular_price, was_price, sale_price, sale_ends_at, on_sale, tax_note, in_stock_online, online_stock_level, purchasable, max_order_quantity, badges, pc_optimum {base_points, bonus_points, bonus_text, offer_text, offers [{title, description, type, starts_at, ends_at}]}, rating, review_count, size, description, features, ingredients, images, notes. requested is the code sent; product_code is the code in the item's own link. Prices are as shown on Shoppers Drug Mart: price is the price shown and price_text the price as written; regular_price is the regular price the page gives and was_price the higher price shown beside a lower one; while a sale price is shown, sale_price and sale_ends_at (UTC, as the page gives it) are set; savings are never computed. in_stock_online and online_stock_level are the page's own online availability and stock level with no store chosen; max_order_quantity is the most one order can hold. pc_optimum lists the PC Optimum points the page shows for the item, as written. upc is set when the item code is a valid barcode; size is the number the page gives, without a unit. Product names, descriptions, features and ingredients are as Shoppers Drug Mart gives them. ${RATINGS} A product Shoppers Drug Mart does not have is a charged 404. Not offered: stores and store stock, the product's category path and variant list, review text. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      code: z.string().regex(/^(?:SDM_|BB_)?\d{6,14}$/i).optional()
        .describe("items[].code of search_shoppersdrugmart or get_shoppersdrugmart_category: the item code (the UPC or EAN on most items, 6 to 14 digits), e.g. 3606000638020. Send code or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on shoppersdrugmart.ca: a /<name>/p/<code>?variantCode=<item code> address (items[].url of search_shoppersdrugmart)."),
    },
    post("product"),
  );
}
