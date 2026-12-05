import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/asda.ts (Asda, one of the UK's largest supermarket chains: asda.com groceries, Great
// Britain, GBP; no George clothing). 1 credit on every tool. Rules the backend enforces and zod here does not: product
// takes exactly one of product_id or url; category page applies to an aisle or shelf path only. No zod `.default()`: the
// MCP SDK would post a defaulted field on every call.

const SITE = "Asda groceries (asda.com, one of the UK's largest supermarket chains; Great Britain, prices in GBP)";
const CREDITS = "1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged.";
const SLOW = "Allow a client timeout of at least 180 s (these pages take 10-60 s).";
const MARKET = "store, country, currency, language";
const ITEM =
  "position, product_id (the input of get_asda_product), name, brand, pack_size, url, image, price, was_price (as shown by Asda; null when it shows none), offer_type (List, Rollback or Dropped, as shown by Asda), unit_price, unit_price_text, unit_of_measure, promotions [{promotion_id, name (e.g. Any 2 for £4), start, end, type}], rewards {type, value_pence, label (Asda Rewards value), end, store_inclusion_count} (as the listing carries it), rating, rating_count, label (e.g. New), label_start, label_end, sponsored, in_stock, stock_store_id (the store the stock figure is for), max_quantity, sold_by, category_path {category, department, aisle, shelf, shelf_id}";
const LIST = `page, page_size, total, total_pages, has_more, count, items [{${ITEM}}]`;
const NOT_BUILT =
  "Not available: review texts (get_asda_product returns the aggregate rating), per-store or per-region prices (Asda's online price is national; stock varies by store) and George clothing.";
const STORE_ROW =
  "position, store_id, name, format (Superstore, Supermarket, Express, Supercentre, Living, George...), closed, address {line1, line2, line3, city, region, postal_code, country_code}, phone, phone_international (the store's public number), latitude, longitude, distance_miles, distance_km, hours [{day, closed, intervals [{open, close}]}], holiday_hours [{date, closed, intervals}], services, facilities, petrol_station, fuel_prices {unit, unleaded, diesel, super_unleaded, super_diesel, effective_date, note}, store_path (the input of get_asda_store), store_page";

const SORTS = ["relevance", "price_asc", "price_desc", "unit_price_asc", "unit_price_desc", "rating_desc"] as const;

const page = () => z.number().int().min(1).max(100).optional().describe("Page (default 1); total_pages says how deep the list goes.");
const postcode = () =>
  z.string().min(2).max(80).describe("A UK postcode or town (e.g. 'LS11 5AD', 'EH1 1YZ', 'Cardiff').");
const radius = () => z.number().int().min(1).max(50).optional().describe("Search radius in miles, 1 to 50 (default 25).");

export function registerAsdaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/asda/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_asda",
    `Search ${SITE}: query, page, sort (relevance, price_asc, price_desc, unit_price_asc, unit_price_desc, rating_desc). Returns ${MARKET}, query, actual_query, sort, ${LIST}, suggestions [{term, hit_count}] (the shop's query suggestions), notes. A search with no match answers 200 with count 0. Prices, Rollback and was prices, multibuys and Asda Rewards values are listed as shown by Asda. ${NOT_BUILT} ${CREDITS} ${SLOW}`,
    {
      query: z.string().min(1).max(100).describe("Search text, as typed in the shop's search box, e.g. 'semi skimmed milk'."),
      page: page(),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default), price_asc, price_desc, unit_price_asc, unit_price_desc (price per kg / unit) or rating_desc: the shop's own sort orders."),
    },
    post("search"),
  );

  server.tool(
    "get_asda_product",
    `One product on ${SITE} in full, by product id or link: ${MARKET}, product_id_requested, product_id, name, brand, size, regulated_name, url, image, price, was_price (as shown by Asda), price_type (e.g. RollBack, Dropped & Locked, as shown by Asda), unit_price_text, rewards {value_pence, label} (Asda Rewards value as shown), gtin {value, type (gtin, or asda_internal_code on own-label lines)}, rating, rating_count, in_stock, orderable, store_availability {store_id, online, today, day_plus_1..4, after_4_days}, max_quantity, sold_by, category_path [{level, id, name}], ingredients, allergens [{allergen, level}], allergy_text, dietary {vegan, vegetarian, halal, kosher}, nutrition {table [{nutrient, headers, values}], per_100_basis, serving_size, per_100_and_serving [{name, per_100, per_serving}]}, storage, storage_type, preparation, origin [{label, country, country_code}], pack_type, manufacturer {name, address}, notes. Multibuy offers are not on the product page (search_asda, get_asda_category and get_asda_offers return them). An id the shop does not have is a charged 404. ${CREDITS} Allow a client timeout of at least 60 s.`,
    {
      product_id: z.union([z.string().min(3).max(12), z.number().int().positive()]).optional()
        .describe("An Asda product id (items[].product_id, the number at the end of the product link, e.g. '165468'). Send this or url."),
      url: z.string().min(20).max(400).optional()
        .describe("Or a product link: https://www.asda.com/groceries/product/<shelf>/<name>/<id>."),
    },
    post("product"),
  );

  server.tool(
    "get_asda_category",
    `One aisle's or shelf's products on ${SITE} by path or link, with paging: ${MARKET}, category, url, level (aisle or shelf), landing false, ${LIST}, notes. A category or department path is a landing page on the shop: it answers level category or department, landing true, and its departments [{id, name, slug, path, url}] or aisles [{id, name, slug, path, url, shelves}] instead of products. A path the shop does not have is a charged 404. ${CREDITS} ${SLOW}`,
    {
      category: z.string().min(1).max(400)
        .describe("A category path as get_asda_categories returns it (aisle or shelf paths answer products, e.g. 'chilled-food/milk-butter-cream-eggs/fresh-milk'; a category or department path answers its landing list) or an asda.com groceries category link."),
      page: page().describe("Page (default 1), on an aisle or shelf path only; total_pages says how deep the list goes."),
    },
    post("category"),
  );

  server.tool(
    "get_asda_categories",
    `The grocery menu of ${SITE}: ${MARKET}, count, categories [{id, name, slug, path, url, departments [{id, name, slug, path, url}]}], notes. With department_id: department {id, name, path, url}, category, count, aisles [{id, name, slug, path, url, shelves [{id, name, slug, path, url}]}]. path is the input of get_asda_category. ${CREDITS}`,
    {
      department_id: z.union([z.string().min(4).max(16), z.number().int().positive()]).optional()
        .describe("A department id (categories[].departments[].id, e.g. '1215339432024') to list its aisles and shelves; omit for the top menu."),
    },
    post("categories"),
  );

  server.tool(
    "get_asda_offers",
    `The offer lists of ${SITE}, a page at a time: type multibuys (Any 2 for £4, 3 for £10 ... with each row's offer text and dates in promotions[]) or rollback (Rollback prices with the was price as shown by Asda). Returns ${MARKET}, type, ${LIST}, notes. ${CREDITS} ${SLOW}`,
    {
      type: z.enum(["multibuys", "rollback"]).optional()
        .describe("multibuys (default: Any 2 for £4, 3 for £10 ...) or rollback (Rollback prices)."),
      page: page(),
    },
    post("offers"),
  );

  server.tool(
    "find_asda_stores",
    `Asda stores near a UK postcode or town, nearest at the top, 10 per answer (${SITE}): ${MARKET}, postcode, radius_miles, offset, total, count, has_more, search_location {postal_code, region, country_code, latitude, longitude}, stores [{${STORE_ROW}}], notes. ${CREDITS}`,
    {
      postcode: postcode(),
      radius: radius(),
      offset: z.number().int().min(0).max(490).optional().describe("Stores to skip, nearest at the top: 0, 10, 20..."),
    },
    post("stores"),
  );

  server.tool(
    "get_asda_store",
    `One Asda store page by link or path (${SITE}): ${MARKET}, store_path_requested, store_id, name, format, closed, address, phone, phone_international, latitude, longitude, hours, holiday_hours, services, facilities, petrol_station, fuel_prices, store_path, store_page, notes. A store page the shop does not have is a charged 404. ${CREDITS}`,
    {
      store: z.string().min(5).max(300)
        .describe("A store page link (stores[].store_page) or its path region/city/store (stores[].store_path, e.g. 'wales/cardiff/capital-retail-park-leckwith-road')."),
    },
    post("store"),
  );

  server.tool(
    "get_asda_fuel_prices",
    `Asda filling-station fuel prices near a UK postcode or town (${SITE}): the 20 closest Asda stores from offset are searched and those with fuel prices are listed. Returns ${MARKET}, postcode, radius_miles, offset, total_stores, stores_searched, has_more, search_location, count, stations [{position, store_id, name, format, address, latitude, longitude, distance_miles, distance_km, unit (pence per litre), unleaded, diesel, super_unleaded, super_diesel, effective_date, note (Asda states the prices as correct at close of business the day before), store_path, store_page}], notes. ${CREDITS}`,
    {
      postcode: postcode(),
      radius: radius(),
      offset: z.number().int().min(0).max(490).optional().describe("Stores to skip, nearest at the top: 0, 20, 40..."),
    },
    post("fuel-prices"),
  );
}
