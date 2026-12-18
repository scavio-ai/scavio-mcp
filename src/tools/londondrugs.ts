import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/londondrugs.ts: London Drugs (londondrugs.com), the Canadian retail and drugstore
// chain. One site, the English site, prices in Canadian dollars as shown; stores in British Columbia, Alberta,
// Saskatchewan and Manitoba. Four tools, 1 credit each. Rules the backend enforces and zod here does not: search takes
// query or category, not both; query needs a letter or digit; filters takes at most 10 facets of up to 20 values, and
// filters.price (a range as facets lists it) is not sent with min_price / max_price; prices take at most 2 decimals and
// min_price is not above max_price; product takes exactly one of product_code or url, and links are on londondrugs.com
// only; stores takes latitude and longitude together, or province, not both. A product London Drugs does not have is a
// charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SITE = "London Drugs (londondrugs.com), the Canadian retail and drugstore chain";
const MARKET = "Canada only: London Drugs' English site, prices in Canadian dollars as shown on London Drugs.";
const PRICES =
  "Prices are as shown on London Drugs: price is the item's price, sale_price is set while London Drugs shows a sale price and list_price is the regular price the page gives; savings are never computed.";
const STOCK =
  "online_stock_units is the exact online stock count London Drugs' page gives (set where the page carries it) and available the page's own availability flag (null for an item with options until a variant is chosen); whether a given store has an item is not part of any answer.";
const RATINGS = "rating and review_count are London Drugs' own figures; review text and reviewer details are never returned.";
const TIME = "Usually 2 to 20 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with London Drugs.";
const ROW =
  "product_code, url, name, brand, image, price, sale_price, list_price, price_range {lower, upper}, available, online_stock_units, max_order_quantity, ship_to_home, in_store_pickup, has_options, options [{name, values}], variants [{product_code, options}], badges, proudly_canadian, rating, review_count, specifications [{name, value}]";

const SORTS = ["recommended", "price_low_to_high", "price_high_to_low", "highest_rated", "name_a_z", "name_z_a"] as const;

const value = z.string().min(1).max(100);
const values = z.union([value, z.array(value).min(1).max(20)]);

export function registerLondonDrugsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/londondrugs/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_londondrugs",
    `Products on ${SITE}, for the words typed or the category chosen, with London Drugs' filters (brand, department, colour, scent, a price range in Canadian dollars, Proudly Canadian and the other facets the page shows) and its 6 sorts (recommended, price low to high, price high to low, highest rated, name A-Z, name Z-A): 16, 32 or 48 results a page, pages 1 to 250, with the total and page count as shown, the facets with their counts and, on a category, its sub-categories with their codes and counts. ${MARKET} Returns site, country, language, currency, query, category_code, filters, price_filter, sort, page, page_size, page_type, redirected, category {code, name, url, subcategories [{code, name, count}]}, total, page_count, has_more, url, count, items [{${ROW}}], facets [{id, name, type, values [{name, value, count}]}], applied_filters [{id, value}], notes. items come in the order London Drugs shows them. London Drugs shows a category page for many words (e.g. headphones or shampoo): the answer then says so (redirected true, page_type category, a note) and carries that category's products, with the filters and sort sent applied there. Product codes are an L or M followed by 7 digits: an M code is an item with options such as a colour or flavour, listed with every variant's L code (has_options true). facets carry the ids and values to send back in filters (brand values also as brand, price ranges as filters.price or min_price / max_price); counts are London Drugs' own. ship_to_home and in_store_pickup are the ways London Drugs lists for the item. Send items[].product_code to get_londondrugs_product for the full item, and category.subcategories[].code back as category. ${PRICES} ${STOCK} ${RATINGS} A page past page_count answers an empty list with a note. Not offered: stock at a given store, the flyer, the ship and pickup filters (they depend on the visitor's own store), review text. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into London Drugs' search box, e.g. toothpaste. Send query or category, not both."),
      category: z.union([z.string().min(1).max(1000), z.number().int().positive().max(999999)]).optional()
        .describe("A category code from get_londondrugs_categories or a search answer's category.subcategories, e.g. 451 (Headphones) or 855 (Shampoo); or a category link on londondrugs.com, a /category/<name>/c/<code> address. Send query or category, not both."),
      brand: values.optional()
        .describe("One brand or a list (any of them), as facets brand lists them, e.g. apple or [\"audio technica\", \"beats\"]."),
      filters: z.record(z.string().min(1).max(64), values).optional()
        .describe("Facet filters: facet id -> one value or a list (any of them), with ids and values as facets lists them, e.g. {\"department\": \"noise_cancelling\"}, {\"colour\": \"black\"} or {\"price\": \"[20 TO 50]\"}. Facets differ by page (brand, department, sub_department, colour, scent, proudly_canadian, product attributes, price ranges). Up to 10 facets; several facets narrow together."),
      min_price: z.number().min(0).max(100000).optional()
        .describe("Lowest price in Canadian dollars, up to 2 decimals (London Drugs' price filter, any range)."),
      max_price: z.number().positive().max(100000).optional()
        .describe("Highest price in Canadian dollars, up to 2 decimals."),
      proudly_canadian: z.boolean().optional()
        .describe("true: London Drugs' Proudly Canadian filter (Canadian Made, Canadian Designed and Product of Canada items)."),
      sort: z.enum(SORTS).optional()
        .describe("recommended (default, London Drugs' own order), price_low_to_high, price_high_to_low, highest_rated, name_a_z or name_z_a."),
      page: z.number().int().min(1).max(250).optional()
        .describe("Page, 1-250 (default 1)."),
      page_size: z.union([z.literal(16), z.literal(32), z.literal(48)]).optional()
        .describe("Results per page: 16 (default, as London Drugs shows them), 32 or 48."),
    },
    post("search"),
  );

  server.tool(
    "get_londondrugs_product",
    `One product on ${SITE} by its product code or link: name, brand, UPC, model, price, sale price and list price as shown with the sale label, the price range across options, the quantity price tiers with their end dates where given, availability, exact online stock units, the most one order can hold, the ship to home, in-store pickup, same-day delivery and special order flags with whether the item is offered for in-store pickup alone, badges, rating and review count, description, specifications, images, the category and its path, the options with every variant's product code, the selected variant with its own UPC, prices and stock, and the protection plans offered with their prices. ${MARKET} Returns site, country, language, currency, requested, product_code, url, name, brand, upc, model, price, sale_price, list_price, sale_label, price_range, price_tiers [{min_quantity, max_quantity, price, sale_price, sale_ends_at}], available, online_stock_units, max_order_quantity, ship_to_home, in_store_pickup, in_store_pickup_only, same_day_delivery, special_order, badges, proudly_canadian, rating, review_count, description, specifications [{name, value}], images, category {code, name}, category_path [{code, name, url}], options [{name, values}], variants [{product_code, options}], selected_variant {product_code, name, upc, model, options, price, sale_price, list_price, price_tiers, available, online_stock_units, max_order_quantity, image}, protection_plans [{name, product_code, price}], notes. sale_label is the label London Drugs shows with a sale price (e.g. As Advertised). price_tiers are the quantity prices the page lists: min_quantity to max_quantity (null = no upper limit) with price and sale_price, sale_ends_at where the page gives an end date. max_order_quantity is the most London Drugs lets one order hold. An item with options (an M code) lists its variants with their option values; selected_variant is the variant the page shows, with its own code, UPC, model, prices and stock, and the top-level price and stock follow it. A variant's L code returns its item (product_code is the M code, requested the code sent) with that variant as selected_variant. ship_to_home, in_store_pickup, in_store_pickup_only, same_day_delivery and special_order are London Drugs' own flags for the item. Product names and descriptions are as London Drugs gives them. ${PRICES} ${STOCK} ${RATINGS} A product London Drugs does not have is a charged 404. Not offered: stock at a given store, review text. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      product_code: z.string().regex(/^[A-Za-z]\d{7}$/).optional()
        .describe("items[].product_code of search_londondrugs: an L or M followed by 7 digits, e.g. M0011787 (an item with colour variants) or L2677794. M codes are items with options; L codes are one item or one variant. Send product_code or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on londondrugs.com: a /products/<name>/p/<code> address (items[].url of search_londondrugs)."),
    },
    post("product"),
  );

  server.tool(
    "get_londondrugs_categories",
    `The category menu of ${SITE} as the site shows it: every category with its code, name, link and sub-categories (up to four levels below the top), the codes search_londondrugs takes as category. ${MARKET} Returns site, country, language, currency, count, top_level, categories [{code, name, url, children}], notes. count is every category in the tree and top_level the top categories (25 top categories and 901 in all on Dec 18, 2026). Send a category's code (or url) to search_londondrugs as category for its products, sub-categories, facets and counts. Takes no input. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_londondrugs_stores",
    `${SITE} stores: with nothing sent, every store of the store directory (78 stores on Dec 18, 2026), or one province's with province, each with its store code, name, link, address, city, province, postal code and phone; with a latitude and longitude, the stores near that point as London Drugs' store locator lists them, by distance, with weekly hours, store, post office and insurance hours as shown, services, department phone numbers, fulfilment types and the same-day delivery flag. London Drugs' stores are in British Columbia, Alberta, Saskatchewan and Manitoba. Returns site, country, language, currency, latitude, longitude, province, count, stores [{store_code, name, url, address, address_2, city, province, postal_code, phone, latitude, longitude, distance_km, hours [{day, opens, closes, closed}], store_hours [{days, opens, closes}], post_office_hours [{days, opens, closes}], insurance_hours [{days, opens, closes}], services, phones [{department, phone}], fulfilment, same_day_delivery}], notes. distance_km is the distance the locator gives. hours are the weekly opening times (24-hour clock, local time); store_hours, post_office_hours and insurance_hours are the opening hours as the store page shows them. Directory rows carry the store link; their latitude, longitude, distance_km, hours, services, phones, fulfilment and same_day_delivery are null (send a latitude and longitude for those). Rows near a point carry no link (url null). Store phones are the stores' published business numbers. A point with no store nearby answers an empty list with a note. Not offered: store search by postal code, stock at a given store. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      latitude: z.number().min(41).max(84).optional()
        .describe("Latitude of a point in Canada, e.g. 49.2827 (downtown Vancouver): the stores near it, by distance. Send with longitude."),
      longitude: z.number().min(-142).max(-52).optional()
        .describe("Longitude of the point (negative, west), e.g. -123.1207. Send with latitude."),
      province: z.string().min(2).max(20).optional()
        .describe("Without a point: the store directory for one province, bc, ab, sk or mb (or the province name, e.g. Alberta). Default: every store."),
    },
    post("stores"),
  );
}
