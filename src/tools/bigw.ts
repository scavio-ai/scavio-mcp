import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/bigw.ts: Big W (bigw.com.au, the Australian discount department store; Australia
// only, AUD). 1 credit a call; get_bigw_product 2; get_bigw_store_stock 2-3. Rules the backend enforces and zod here
// does not: product takes code or url; store-stock takes code and store_id; prices takes up to 150 codes. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call. Prices, was / strike / recommended prices and
// promotions are returned as shown by Big W; Scavio computes no saving.

export function registerBigwTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/bigw/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_bigw",
    "Search Big W (bigw.com.au, the Australian discount department store chain; Australian stores, AUD; Big W has no New Zealand site). Scavio fetches the public Big W page on request. Keywords, with sort (relevance, name_asc, name_desc, price_asc, price_desc, newest). Filters: in_stock, category_id, brand, deal (clearance, price_drop, big_deal, lowest_7_days, lowest_14_days, new, special) and sold_by (big_w, marketplace). Returns country, currency, query, sort, filters, redirect (the Big W page the search box would open for this term, if any) and redirect_category, total, page, page_size (48), max_page, count, has_more, items [{position, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored}], sponsored (products Big W promotes on the page, kept apart from items; often empty), facets [{filter, label, type, values [{value, count}] or min / max}] (as Big W returns them: category ids, price range, deal, brand, size, colour, sold by, condition, rating, ...), notes, suggestions. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      query: z.string().min(1).max(200)
        .describe("Keywords, as typed in the Big W search box. Example: air fryer."),
      page: z.number().int().min(1).max(42).optional()
        .describe("Page (1-42), 48 items per page; Big W lists up to 2,000 results per listing."),
      sort: z.enum(["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "newest"]).optional()
        .describe("relevance (default), name_asc, name_desc, price_asc, price_desc or newest."),
      in_stock: z.boolean().optional()
        .describe("true: restrict to items Big W shows as in stock."),
      category_id: z.union([z.string().min(1).max(200), z.number().int().positive()]).optional()
        .describe("Restrict to this category (categories[].category_id, e.g. 6412118)."),
      brand: z.string().min(1).max(80).optional()
        .describe("Restrict to this brand, as Big W lists it (items[].brand, e.g. Breville; any case)."),
      deal: z.enum(["clearance", "price_drop", "big_deal", "lowest_7_days", "lowest_14_days", "new", "special"]).optional()
        .describe("A deal filter: clearance, price_drop, big_deal, lowest_7_days, lowest_14_days, new or special (Big W's own deal labels)."),
      sold_by: z.enum(["big_w", "marketplace"]).optional()
        .describe("big_w (sold by Big W) or marketplace (sold by a marketplace seller)."),
    },
    post("search"),
  );

  server.tool(
    "get_bigw_suggestions",
    "The search suggestions Big W shows for the start of a search: country, query, count, suggestions, redirect. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      query: z.string().min(1).max(100)
        .describe("The start of a search, as typed. Example: kettle."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_bigw_product",
    "One Big W product by code or product link: country, currency, requested_code, state, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored, description (plain text, up to 1,000 characters), features, specifications [{name, value}] (article number, dimensions, weight, release date, ...), category_path, images, flags {preorder, online_only, in_store_only, home_delivery_only, delivered_by_supplier, layby, afterpay, zip_pay}, delivery_types, logistic_type, page_listing_status, base_product_code, variant_info {size, colour}, page_variants [{code, name, size, colour, listing_status}], page_read, notes. Prices come from Big W's price lookup (optionally for a state). An unknown code is a charged 404 (1 credit). 2 credits (1 when the product page does not answer and just the price fields are returned, page_read false). Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      code: z.union([z.string().min(1).max(60), z.number().int().positive()]).optional()
        .describe("A Big W product code (items[].code, e.g. 6000502, or a colour group such as 1822801-blossom)."),
      url: z.string().min(1).max(400).optional()
        .describe("A bigw.com.au product link (https://www.bigw.com.au/product/<name>/p/<code>), instead of code."),
      state: z.enum(["NAT", "NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"]).optional()
        .describe("NAT (national, default) or a state / territory: NSW, VIC, QLD, WA, SA, TAS, ACT, NT."),
    },
    post("product"),
  );

  server.tool(
    "get_bigw_prices",
    "Prices of up to 150 Big W products in one call, national or for one state / territory: country, currency, state, requested, count, not_found (codes Big W returned nothing for), items [{position, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored}], notes. None found is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      codes: z.array(z.union([z.string().min(1).max(60), z.number().int().positive()])).min(1).max(150)
        .describe("1 to 150 Big W product codes (items[].code). Example: [\"6000502\", \"6017521\", \"447607\"]."),
      state: z.enum(["NAT", "NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"]).optional()
        .describe("NAT (national, default) or a state / territory: NSW, VIC, QLD, WA, SA, TAS, ACT, NT."),
    },
    post("prices"),
  );

  server.tool(
    "get_bigw_category",
    "One Big W category's products by category id, 48 per page, with sort and filters (in_stock, brand, deal, sold_by). Returns country, currency, category_id, sort, filters, total, page, page_size (48), max_page, count, has_more, items [{position, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored}], sponsored (products Big W promotes on the page, kept apart from items; often empty), facets [{filter, label, type, values [{value, count}] or min / max}] (as Big W returns them: category ids, price range, deal, brand, size, colour, sold by, condition, rating, ...), notes. A category with no products is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      category_id: z.union([z.string().min(1).max(200), z.number().int().positive()])
        .describe("A Big W category id (categories[].category_id, e.g. 6412118 PS5) or a bigw.com.au category link (.../c/6412118)."),
      page: z.number().int().min(1).max(42).optional()
        .describe("Page (1-42), 48 items per page; Big W lists up to 2,000 results per listing."),
      sort: z.enum(["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "newest"]).optional()
        .describe("relevance (default), name_asc, name_desc, price_asc, price_desc or newest."),
      in_stock: z.boolean().optional()
        .describe("true: restrict to items Big W shows as in stock."),
      brand: z.string().min(1).max(80).optional()
        .describe("Restrict to this brand, as Big W lists it (items[].brand, e.g. Breville; any case)."),
      deal: z.enum(["clearance", "price_drop", "big_deal", "lowest_7_days", "lowest_14_days", "new", "special"]).optional()
        .describe("A deal filter: clearance, price_drop, big_deal, lowest_7_days, lowest_14_days, new or special (Big W's own deal labels)."),
      sold_by: z.enum(["big_w", "marketplace"]).optional()
        .describe("big_w (sold by Big W) or marketplace (sold by a marketplace seller)."),
    },
    post("category"),
  );

  server.tool(
    "get_bigw_categories",
    "Big W's category tree as the site's navigation lists it: country, category_id, count, categories [{category_id (the input of get_bigw_category), name, slug, level, parent_id, url, hidden, children [...]}]. With category_id: that category and its subcategories (an unknown id is a charged 404). 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      category_id: z.union([z.string().min(1).max(200), z.number().int().positive()]).optional()
        .describe("A category id: that category and its subcategories. Without it: the whole tree. Example: 6412."),
    },
    post("categories"),
  );

  server.tool(
    "get_bigw_brand",
    "One brand's products at Big W, 48 per page, with sort and filters (in_stock, category_id, deal, sold_by). Returns country, currency, brand, sort, filters, total, page, page_size (48), max_page, count, has_more, items [{position, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored}], sponsored (products Big W promotes on the page, kept apart from items; often empty), facets [{filter, label, type, values [{value, count}] or min / max}] (as Big W returns them: category ids, price range, deal, brand, size, colour, sold by, condition, rating, ...), notes. A brand with no products is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      brand: z.string().min(1).max(80)
        .describe("A brand name as Big W lists it (items[].brand or the brand facet, e.g. Breville, LEGO; any case)."),
      page: z.number().int().min(1).max(42).optional()
        .describe("Page (1-42), 48 items per page; Big W lists up to 2,000 results per listing."),
      sort: z.enum(["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "newest"]).optional()
        .describe("relevance (default), name_asc, name_desc, price_asc, price_desc or newest."),
      in_stock: z.boolean().optional()
        .describe("true: restrict to items Big W shows as in stock."),
      category_id: z.union([z.string().min(1).max(200), z.number().int().positive()]).optional()
        .describe("Restrict to this category (categories[].category_id, e.g. 6412118)."),
      deal: z.enum(["clearance", "price_drop", "big_deal", "lowest_7_days", "lowest_14_days", "new", "special"]).optional()
        .describe("A deal filter: clearance, price_drop, big_deal, lowest_7_days, lowest_14_days, new or special (Big W's own deal labels)."),
      sold_by: z.enum(["big_w", "marketplace"]).optional()
        .describe("big_w (sold by Big W) or marketplace (sold by a marketplace seller)."),
    },
    post("brand"),
  );

  server.tool(
    "get_bigw_deals",
    "Big W products under one of its deal labels, 48 per page: clearance, price_drop, big_deal, lowest_7_days, lowest_14_days, new or special, optionally within a category or brand. Labels, was prices and savings are returned as shown by Big W. The printed catalogue is not covered. Returns country, currency, type, deal_label, sort, filters, total, page, page_size (48), max_page, count, has_more, items [{position, code (the input of get_bigw_product, prices and store_stock), name, brand, url, image, ean, gtin, mpn, barcodes [{barcode, primary, type}], price, price_max (the top of a price range across sizes / colours, else null), was_price, was_date and was_date_text, saving and saving_max, unit_price, unit_price_unit and unit_price_text (e.g. $1.35 / 100SS), price_label (e.g. PRICE DROP, 40% OFF, 1/2 PRICE, BIG DEAL, CLEARANCE), clearance, online_only_promotion, promo_labels [{type, text}], label_prices [{type, price}], rewards_offer {message, starts_at, ends_at} (all as shown by Big W, null when it shows none; Scavio computes no saving), price_state, currency (AUD), in_stock, listing_status, condition, max_quantity, sold_by (BIG W or Marketplace Seller), vendors (business names), categories [{category_id, name}], pickup, layby, collectable, deliverable, delivery {standard, express, priority, minimum_fee}, variants [{code, size, colour, listing_status}], rating (the average star rating Big W shows; review texts and counts are not returned), sponsored}], sponsored (products Big W promotes on the page, kept apart from items; often empty), facets [{filter, label, type, values [{value, count}] or min / max}] (as Big W returns them: category ids, price range, deal, brand, size, colour, sold by, condition, rating, ...), notes. No products is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      type: z.enum(["clearance", "price_drop", "big_deal", "lowest_7_days", "lowest_14_days", "new", "special"])
        .describe("clearance (Clearance), price_drop (Price Drop), big_deal (Big Deal), lowest_7_days (Lowest price in 7 days), lowest_14_days (Lowest price in 14 days), new (New) or special (Special): Big W's own deal labels."),
      page: z.number().int().min(1).max(42).optional()
        .describe("Page (1-42), 48 items per page; Big W lists up to 2,000 results per listing."),
      sort: z.enum(["relevance", "name_asc", "name_desc", "price_asc", "price_desc", "newest"]).optional()
        .describe("relevance (default), name_asc, name_desc, price_asc, price_desc or newest."),
      in_stock: z.boolean().optional()
        .describe("true: restrict to items Big W shows as in stock."),
      category_id: z.union([z.string().min(1).max(200), z.number().int().positive()]).optional()
        .describe("Restrict to this category (categories[].category_id, e.g. 6412118)."),
      brand: z.string().min(1).max(80).optional()
        .describe("Restrict to this brand, as Big W lists it (items[].brand, e.g. Breville; any case)."),
      sold_by: z.enum(["big_w", "marketplace"]).optional()
        .describe("big_w (sold by Big W) or marketplace (sold by a marketplace seller)."),
    },
    post("deals"),
  );

  server.tool(
    "get_bigw_stores",
    "The Big W stores nearest an Australian postcode, suburb or point (up to 50), sorted by distance: country, location {postcode, suburb, state, latitude, longitude}, max, total_stores, count, stores [{position, store_id (the input of get_bigw_store_stock), name, address {street, suburb, state, postcode}, latitude, longitude, phone (the store's own line), opening_hours [{day, hours}], trading_hours [[{day, hours}]], services, distance_km}], notes. An unknown postcode or suburb is a charged 404. 1 credit. Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged.",
    {
      postcode: z.union([z.string().min(3).max(4), z.number().int().positive()]).optional()
        .describe("A 4-digit Australian postcode. Example: 2000."),
      suburb: z.string().min(2).max(60).optional()
        .describe("An Australian suburb name, instead of postcode. Example: Parramatta."),
      latitude: z.number().min(-44).max(-9).optional()
        .describe("Latitude, with longitude, instead of postcode. Example: -33.8688."),
      longitude: z.number().min(112).max(154).optional()
        .describe("Longitude, with latitude. Example: 151.2093."),
      max: z.number().int().min(1).max(50).optional()
        .describe("How many stores (1-50, default 10)."),
    },
    post("stores"),
  );

  server.tool(
    "get_bigw_store_stock",
    "Whether one Big W product is in stock at up to 10 stores, with pickup and, for a delivery postcode, the delivery options and estimates, as the product page shows them: country, code, store_ids, delivery_location {postcode, suburb, suburb_looked_up}, count, in_stock_count, stores [{store_id, in_store_status (inStock, lowStock or outOfStock), in_store_available, pickup_available, pickup_drive_up, pickup_service_desk, pickup_capacity, listed}], delivery [{option, method, available, estimate, from_date, to_date, postcode, suburb}], minimum_delivery_fee, notes. Big W shows no unit counts. 2 credits; 3 with a delivery_postcode and no delivery_suburb (the suburb is looked up first). Billed on what the request spent (credits_used). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 180 s.",
    {
      code: z.union([z.string().min(1).max(60), z.number().int().positive()])
        .describe("A Big W product code (items[].code). Example: 6017521."),
      store_id: z.union([z.string().min(1).max(4), z.number().int().positive(), z.array(z.union([z.string().min(1).max(4), z.number().int().positive()])).min(1).max(10)])
        .describe("1 to 10 Big W store ids (stores[].store_id, e.g. 0130). Example: [\"0130\", \"0121\"]."),
      delivery_postcode: z.union([z.string().min(3).max(4), z.number().int().positive()]).optional()
        .describe("A 4-digit Australian postcode: adds the delivery options and estimates for it. Example: 2171."),
      delivery_suburb: z.string().min(2).max(60).optional()
        .describe("The suburb of delivery_postcode. Without it, the suburb Big W lists at the top for the postcode is used (3 credits instead of 2). Example: Horningsea Park."),
    },
    post("store-stock"),
  );
}
