import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/coles.ts (Coles, coles.com.au, one of Australia's two largest supermarket chains;
// Australia only, AUD). 1 credit on every tool. Prices, stock units and aisles are per store (store_id, default 7674).
// Rules the backend enforces and zod here does not: product takes product_id or url; store takes store_id or url. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "Coles (coles.com.au, one of Australia's two largest supermarket chains; Australia only, prices in AUD)";
const BILL =
  "1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.";
const STORE =
  "Coles prices and stocks by store: send store_id for the store you choose (default 7674, the store Coles shows a visitor who has not chosen one). store_requested is the store asked for, store_used the store the page priced at, store_matches whether they agree. Regional and remote stores can price differently from metro ones. A store number Coles does not know is a charged 404.";
const PRICE =
  "price, was_price, save_amount, save_text, save_percent and price_text exactly as shown by Coles (Scavio computes no saving), unit_price {price, per_quantity, per_unit} and unit_price_text (e.g. $1.65/ 1L), sold_by_weight, promotion_type (EVERYDAY, SPECIAL, NEW ...), special_type (MULTI_SAVE, PERCENT_OFF), offer_text (e.g. Pick any 3 for $12), multibuy {quantity, price_each, unit_price_text, instruction}, online_special, currency (AUD)";
const ITEM = `position, product_id (the input of get_coles_product), name, brand, size, description, url, image, ${PRICE}, available, availability_type, stock_units (units at the store), aisle {aisle, side, shelf, text}, retail_limit, promotional_limit, age_restricted, fresh_life, categories [{department, category, subcategory with their ids}], variations_count, sponsored`;
const LIST = `country, currency, store_requested, store_used, store_matches, special, sort (as the page applied it), total, page, page_size (48), max_page, count, has_more, items [{${ITEM}}], facets {brands, allergens, dietary, specials: [{id, name, count}]}, categories [{id, name, slug, level, count}], did_you_mean, notes`;
const NOT_SHOWN = "Coles shows no end date for its specials; Flybuys member prices and reviews are not shown and not returned.";

const SPECIALS = ["half_price", "multibuy"] as const;
const LIST_SORTS = ["recommended", "price_asc", "unit_price_asc", "best_selling"] as const;

const storeId = () =>
  z.union([z.string().min(1).max(10), z.number().int().positive()]).optional()
    .describe("A Coles store number (find_coles_stores stores[].store_id of a brand_id COL store, e.g. '313' Karratha WA). Prices, stock and aisles are that store's. Default 7674.");
const page = () => z.number().int().min(1).max(200).optional().describe("Page (1-200), 48 products per page.");
const special = () => z.enum(SPECIALS).optional().describe("Only products on this kind of special: half_price or multibuy.");
const listSort = () =>
  z.enum(LIST_SORTS).optional().describe("recommended (the page's own order), price_asc, unit_price_asc or best_selling.");

export function registerColesTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/coles/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_coles",
    `Search ${SITE} by keywords or a product id, priced at the store you choose, with Coles' brand, allergen, dietary and special filter counts. ${STORE} Returns query, ${LIST}. ${NOT_SHOWN} ${BILL}`,
    {
      query: z.string().min(1).max(150).describe("Keywords, or a Coles product id, e.g. 'milk'."),
      sort: z.enum(["relevance", "price_asc", "unit_price_asc"]).optional().describe("relevance (default), price_asc or unit_price_asc."),
      special: special(),
      page: page(),
      store_id: storeId(),
    },
    post("search"),
  );

  server.tool(
    "get_coles_product",
    `One product on ${SITE} by id or link, priced at the store you choose, with its stock units and aisle at that store. ${STORE} Returns country, currency, store_requested, store_used, store_matches, product_id, name, brand, brand_id (the input of get_coles_brand), size, description, long_description, barcode (EAN), url, image, images, ${PRICE}, available, availability_type, stock_units, aisle, retail_limit, promotional_limit, age_restricted, fresh_life, ingredients, allergens, dietary, dimensions, storage, additional_info [{title, text}], lifestyle, claims, country_of_origin {country, statement, australian_ingredients_percent}, nutrition {servings_per_package, serving_size, per_serving, per_100 [{nutrient, value, daily_intake}]}, categories, related_categories [{name, path, url}], variations_count, variations and sizes [{product_id, name, brand, size, available, url}], last_updated, notes. An unknown product id is a charged 404. ${BILL}`,
    {
      product_id: z.union([z.string().min(1).max(12), z.number().int().positive()]).optional()
        .describe("A Coles product id (items[].product_id, e.g. '8150288'). Send this or url."),
      url: z.string().min(1).max(400).optional().describe("Or a coles.com.au/product/... link, instead of product_id."),
      store_id: storeId(),
    },
    post("product"),
  );

  server.tool(
    "get_coles_category",
    `One category's products on ${SITE} by path (1 to 3 levels), priced at the store you choose. ${STORE} Returns category, category_url, ${LIST}. An unknown category is a charged 404. ${BILL}`,
    {
      category: z.string().min(1).max(300)
        .describe("A category path, 1 to 3 levels as Coles writes it (get_coles_categories categories[].path, e.g. 'dairy-eggs-fridge/milk' or 'pantry/breakfast/breakfast-cereal'), or a coles.com.au/browse/... link."),
      sort: listSort(),
      special: special(),
      page: page(),
      store_id: storeId(),
    },
    post("category"),
  );

  server.tool(
    "get_coles_categories",
    `The category tree of ${SITE} as the site lists it: country, category, count (categories in the answer), departments, categories [{id, name, slug, path (the input of get_coles_category), level, count (products), seasonal, url, children [...]}] (3 levels), notes. With category: that category's subcategories. An unknown category is a charged 404. ${BILL}`,
    {
      category: z.string().min(1).max(300).optional()
        .describe("A category path, e.g. 'dairy-eggs-fridge': its subcategories. Without it: every Coles department with its categories and subcategories."),
    },
    post("categories"),
  );

  server.tool(
    "get_coles_specials",
    `The products ${SITE} has on special this week, priced at the store you choose: every special, or half price or multibuy only. Was prices and savings are returned as shown by Coles. ${STORE} Returns type, ${LIST}. ${NOT_SHOWN} ${BILL}`,
    {
      type: z.enum(SPECIALS).optional().describe("half_price or multibuy. Without it: every product on special."),
      sort: listSort(),
      page: page(),
      store_id: storeId(),
    },
    post("specials"),
  );

  server.tool(
    "get_coles_brand",
    `One brand's products on ${SITE}, priced at the store you choose (best sellers first unless sort says otherwise). ${STORE} Returns brand_id, brand_name, ${LIST}. An unknown brand is a charged 404. ${BILL}`,
    {
      brand: z.union([z.string().min(1).max(300), z.number().int().positive()])
        .describe("A Coles brand id (facets.brands[].id of a search, e.g. '3955134709' Coles), its slug-id as Coles writes it ('air-wick-3308789130') or a coles.com.au/brands/... link."),
      sort: listSort(),
      special: special(),
      page: page(),
      store_id: storeId(),
    },
    post("brand"),
  );

  server.tool(
    "get_coles_store",
    `One Coles store by store number or link: country, store_requested, store_id, name, brand, address {street, suburb, state, postcode}, latitude, longitude, phone (the store's own number), hours_today, hours [{days, hours}], holiday_hours [{date, holiday, hours, open}], services, next_door_stores, collection_point_id, url, notes. An unknown store number is a charged 404. ${BILL}`,
    {
      store_id: z.union([z.string().min(1).max(10), z.number().int().positive()]).optional()
        .describe("A Coles store number (find_coles_stores stores[].store_id, e.g. '313'). Send this or url."),
      url: z.string().min(1).max(300).optional()
        .describe("Or a coles.com.au/find-stores/coles/... store link, instead of store_id."),
    },
    post("store"),
  );

  server.tool(
    "find_coles_stores",
    `The Coles group stores nearest to an Australian postcode or suburb, as the Coles store finder lists them (up to 50, nearest first): country, location, searched_place {suburb, state, postcode, latitude, longitude} (the first place Coles suggests for the location), other_matches, coles_only, count, stores [{position, store_id (for a brand_id COL store, the input of store_id everywhere), brand_id (COL Coles Supermarkets, LQR Liquorland, FCL First Choice Liquor, VIN Vintage Cellars), brand, name, address, latitude, longitude, distance_km, phone, trading, hours_today, open_now, holiday_today, services, next_door_stores, url}], notes. A location Coles has no suggestion for is a charged 404. 1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged. Takes 15-30 s: allow a client timeout of at least 180 s.`,
    {
      location: z.union([z.string().min(1).max(60), z.number().int().positive()])
        .describe("A 4-digit Australian postcode (e.g. '2000') or a suburb name (e.g. 'Fremantle')."),
      coles_only: z.boolean().optional()
        .describe("true: Coles Supermarkets stores only. Default false: every Coles group store the finder lists (Coles, Liquorland, First Choice Liquor, Vintage Cellars)."),
    },
    post("stores"),
  );
}
