import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/vestiaire.ts: Vestiaire Collective (vestiairecollective.com, the pre-owned luxury
// fashion marketplace; one global catalogue in 12 currencies and 10 languages). 1 credit on every tool; 2 for
// get_vestiaire_category by catalog path. Rules the backend enforces and zod here does not: country must be one of the
// 16 buyer countries, currency one of the 12, language one of the 10; (page - 1) x limit must be at most 1,000; a query
// is required unless a filter or feed is set. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call. Prices are as shown by Vestiaire Collective; original_price is the seller's own earlier price, never retail.

const COUNTRIES = "US, GB, FR, DE, IT, ES, NL, SE, DK, CH, KR, HK, JP, SG, AU, CA";
const CURRENCIES = "USD, EUR, GBP, HKD, KRW, CHF, SEK, AUD, JPY, CAD, SGD, DKK";
const LANGUAGES = "en, us, fr, de, es, it, nl, sv, ko, zh-HK";
const CONDITIONS = "never_worn_with_tag, never_worn, very_good, good, fair";

const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const SITE = "Vestiaire Collective (vestiairecollective.com, the pre-owned luxury fashion marketplace). Scavio fetches the public Vestiaire Collective page on request; Vestiaire Collective publishes no public API.";
const MARKET = "market {country, currency, language} (echoed)";
const PRICES = "Prices are as shown by Vestiaire Collective in the market currency; original_price is the seller's own earlier price (never a retail price) and price_drop_percent the site's own figure.";
const SELLER_ROW = "seller {id, rating_badge (Trusted / Expert as the site shows), official_store, shop_name for official stores only}";
const ROW = `id (the input of get_vestiaire_product), name, brand {id, name}, model {id, name}, url, price {amount, currency, formatted}, original_price, price_drop_percent, sold, size, colors, item_country (where the item is), likes, universe, listed_at, image, images, vintage, we_love, exceptional_piece, direct_shipping_eligible, ${SELLER_ROW}`;
const LIST = `total (Vestiaire Collective counts at most 10,000: total_capped), page, limit, offset, has_more, count, items [{position, ${ROW}}], price_stats {min, max}, facets [{filter (the input it feeds), field, values [{value, name, count, parent_id}]}], refinements [{label, query}], notes. Results are served up to offset 1,000 (about 1,050 per query): narrow with filters for more`;
const PRIVACY = "Private sellers are returned without name, username or picture; business sellers (B2C, pro or official store) with their shop name and username.";

const idField = () => z.union([z.string().min(1).max(12), z.number().int().positive()]);
const ids = (description: string) =>
  z.union([idField(), z.array(idField()).min(1).max(10)]).optional().describe(description);
const strs = (max: number, description: string) =>
  z.union([z.string().min(1).max(max), z.array(z.string().min(1).max(max)).min(1).max(10)]).optional().describe(description);

const market = () => ({
  country: z.string().min(2).max(2).optional()
    .describe(`The buyer country (${COUNTRIES}; default US). Item page prices depend on it; listings rank local items first.`),
  currency: z.string().min(3).max(3).optional()
    .describe(`Price currency (${CURRENCIES}); default: the buyer country's.`),
  language: z.string().min(2).max(5).optional()
    .describe(`Language of names, conditions and categories (${LANGUAGES}; us = English for the United States, en = English elsewhere); default: the buyer country's.`),
});
const sort = () =>
  z.enum(["relevance", "newest", "price_asc", "price_desc"]).optional()
    .describe("relevance (default), newest (listing date), price_asc or price_desc.");
const availability = () =>
  z.enum(["for_sale", "sold", "all"]).optional().describe("for_sale (default), sold or all.");
const paging = () => ({
  page: z.number().int().min(1).max(1001).optional()
    .describe("Page (1-based). (page - 1) x limit must be at most 1,000: Vestiaire Collective serves results up to offset 1,000."),
  limit: z.number().int().min(1).max(60).optional().describe("Results per page (1-60, default 48)."),
});
const filters = () => ({
  brand_id: ids("Designer ids (get_vestiaire_brands brands[].id, e.g. 50 Chanel), up to 10."),
  model_id: ids("Model ids (items[].model.id, e.g. 7597), up to 10."),
  universe: z.union([z.string().max(10), z.number().int()]).optional().describe("women, men or kids (or 1, 2, 3)."),
  top_category_id: ids("Top category ids (get_vestiaire_categories top_category_id, e.g. 5 women's bags)."),
  category_id: ids("Category ids (get_vestiaire_categories category_id, e.g. 59 handbags)."),
  subcategory_id: ids("Subcategory ids (get_vestiaire_categories subcategory_id, e.g. 203 crossbody bags)."),
  condition: strs(30, `${CONDITIONS} (Vestiaire Collective's own condition grades).`),
  color_id: ids("Color ids (facets: color_id, e.g. 14 black)."),
  material_id: ids("Material ids (facets: material_id, e.g. 3 leather)."),
  seller_id: ids("Seller ids (items[].seller.id)."),
  size: strs(20, 'Size values from the size facets, "<group>:<id>" (e.g. "size3:6#33").'),
  item_country: strs(2, "Where the item is located (2-letter codes, e.g. FR)."),
  seller_badge: strs(10, "trusted, expert (the site's seller badges)."),
  vintage: z.boolean().optional().describe("true: items Vestiaire Collective marks as vintage."),
  direct_shipping: z.boolean().optional().describe("true: items eligible for direct shipping from the seller."),
  price_range: strs(10, "The site's price buckets in the market currency: 0-100, 100-500, 500+ (an exact minimum / maximum is not offered: Vestiaire Collective ignores it)."),
  price_drop_min: z.number().int().optional()
    .describe("20, 30, 40 or 50: the price is at least this % below the seller's own original price (the site's price-drop filter)."),
  feed: z.string().optional().describe("A curated feed the home page lists: vintage, we_love, new_items_for_you, trendy_items."),
});
const FILTERS = `Filters: brand_id, model_id, universe (women, men, kids), top_category_id, category_id, subcategory_id, condition (${CONDITIONS}), color_id, material_id, seller_id, size, item_country, seller_badge (trusted, expert), vintage, direct_shipping, price_range (0-100, 100-500, 500+ in the market currency; exact minimum / maximum prices are not offered), price_drop_min (20, 30, 40, 50) and feed (vintage, we_love, new_items_for_you, trendy_items)`;
const sellerId = () =>
  z.union([idField(), z.string().max(200)])
    .describe("A seller id (items[].seller.id or the product's seller.id) or a vestiairecollective.com/profile/<id>/ link. Example: 19199976.");

export function registerVestiaireTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/vestiaire/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_vestiaire",
    `Search ${SITE} Keywords with sort (relevance, newest, price_asc, price_desc) and availability (for_sale default, sold, all). ${FILTERS}. Returns query, ${MARKET}, sort, availability, filters, ${LIST}. ${PRICES} Not available: campaign pages (use price_drop_min), similar items, price history, seller reviews (none public). ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords, as typed in the search box. Required unless a filter or feed is set. Example: chanel bag."),
      sort: sort(),
      availability: availability(),
      ...paging(),
      ...market(),
      ...filters(),
    },
    post("search"),
  );

  server.tool(
    "get_vestiaire_sold",
    `Sold listings Vestiaire Collective still shows for a query and / or filters, as shown by Vestiaire Collective: a partial record (a seller can count more sales than are listed). The price is the listing's last price as shown; the sale date is on get_vestiaire_product (sold_at). Same filters and market as search_vestiaire. Returns query, ${MARKET}, sort, filters, ${LIST}. ${ONE}`,
    {
      query: z.string().min(1).max(200).optional()
        .describe("Keywords. Required unless a filter is set. Example: hermes birkin."),
      sort: sort(),
      ...paging(),
      ...market(),
      ...filters(),
    },
    post("sold"),
  );

  server.tool(
    "get_vestiaire_product",
    `One Vestiaire Collective item by id or link, priced for the buyer country: requested_id, ${MARKET}, id, name, url, price, original_price (the seller's own earlier price, struck through on the page; never a retail price), sold, sold_at, reserved, available, make_an_offer, likes, condition {id, key, name}, size {size, standard}, measurements [{name, value}], measurements_text, unit, brand, model, color, material, universe, top_category, category, subcategory (each {id, name}), description (the seller's text as shown, up to 2,000 characters), description_language, description_translated, images, flags, listed_at, ships_from, buyable, authentication {included, title, text, tag, status} (the site's own authentication block and line, as the page shows them), seller {id, profile_url, country_iso, segment (C2C / B2C), business, badges, rating_badge, products_sold, products_listed, sales_history {sold, shipped, cancelled, from, to} (the last 6 months as shown), ships_within, on_vacation; shop_name and username for business sellers}, notes. ${PRIVACY} No price breakdown or fees. An unknown id is a charged 404. ${ONE}`,
    {
      id: idField().optional().describe("A Vestiaire Collective item id (items[].id). Example: 74535422."),
      url: z.string().min(1).max(500).optional()
        .describe("An item link (https://<language>.vestiairecollective.com/.../<name>-<id>.shtml), instead of id."),
      ...market(),
    },
    post("product"),
  );

  server.tool(
    "get_vestiaire_seller",
    `A Vestiaire Collective seller's public profile, as shown by Vestiaire Collective: ${MARKET}, id, profile_url, country_iso, segment (C2C / B2C), business, badges (e.g. pro, direct-shipping), rating_badge, products_sold, products_listed, followers, ships_within, on_vacation (shop_name and username for business sellers), notes. ${PRIVACY} No public seller reviews exist. An unknown id is a charged 404. ${ONE}`,
    {
      seller_id: sellerId(),
      ...market(),
    },
    post("seller"),
  );

  const { seller_id: _seller, ...filtersNoSeller } = filters();
  server.tool(
    "get_vestiaire_seller_listings",
    `A Vestiaire Collective seller's listings, for_sale (default) or sold (the sold listings Vestiaire Collective still shows, a partial record), newest first by default: seller_id, status, ${MARKET}, sort, filters, ${LIST}. Other filters as search_vestiaire. ${ONE}`,
    {
      seller_id: sellerId(),
      status: z.enum(["for_sale", "sold"]).optional().describe("for_sale (default) or sold."),
      sort: sort(),
      ...paging(),
      ...market(),
      ...filtersNoSeller,
    },
    post("seller-listings"),
  );

  server.tool(
    "get_vestiaire_brands",
    `Vestiaire Collective's designer directory (about 13,700 designers, the same in every language): ${MARKET}, query, total, count, brands [{id (the input of get_vestiaire_brand and brand_id), name, slug, url}], notes. Optionally filtered by name. A large answer (several seconds). ${ONE}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Optional: keep designers whose name contains this text (any case). Example: chanel."),
      ...market(),
    },
    post("brands"),
  );

  const { brand_id: _brand, ...filtersNoBrand } = filters();
  server.tool(
    "get_vestiaire_brand",
    `One designer's listings at ${SITE} By brand_id, with sort, availability, filters and market as search_vestiaire: brand {id, name}, ${MARKET}, sort, availability, filters, ${LIST}. ${PRICES} No listings is a charged 404. ${ONE}`,
    {
      brand_id: idField().describe("One designer id (get_vestiaire_brands brands[].id). Example: 50 (Chanel)."),
      sort: sort(),
      availability: availability(),
      ...paging(),
      ...market(),
      ...filtersNoBrand,
    },
    post("brand"),
  );

  server.tool(
    "get_vestiaire_categories",
    `Vestiaire Collective's category tree in the market language, with the listing count the site shows for each: ${MARKET}, universe, universes [{universe, universe_id, name, count, top_categories [{top_category_id, name, count, categories [{category_id, name, count, subcategories [{subcategory_id, name, count}]}]}]}], top_category_count, category_count, subcategory_count. The ids are the inputs of get_vestiaire_category and the category filters. Optionally one universe. ${ONE}`,
    {
      universe: z.string().optional().describe("Optional: women, men or kids."),
      ...market(),
    },
    post("categories"),
  );

  server.tool(
    "get_vestiaire_category",
    `One category's listings at ${SITE} By top_category_id / category_id / subcategory_id (1 credit), or by a catalog page path such as /women-bags/chanel/ (2 credits: the page is read for the ids it stands for, returned as resolved_filters, then its listings). Sort, availability, filters and market as search_vestiaire. Returns path, resolved_filters, ${MARKET}, sort, availability, filters, ${LIST}. ${PRICES} An unknown path or no listings is a charged 404. ${BILL}`,
    {
      path: z.string().min(1).max(300).optional()
        .describe("A catalog page path or link (category and / or designer pages, e.g. /women-bags/chanel/, /men-shoes/), instead of ids: 2 credits."),
      sort: sort(),
      availability: availability(),
      ...paging(),
      ...market(),
      ...filters(),
    },
    post("category"),
  );

  server.tool(
    "get_vestiaire_suggestions",
    `The search suggestions Vestiaire Collective shows for the start of a search: ${MARKET}, query, universe, count, suggestions [{text, type}], brands. ${ONE}`,
    {
      query: z.string().min(1).max(100).describe("The start of a search, as typed. Example: birk."),
      universe: z.string().optional().describe("women (default), men or kids."),
      ...market(),
    },
    post("suggestions"),
  );
}
