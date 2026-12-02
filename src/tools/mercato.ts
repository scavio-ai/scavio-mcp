import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/mercato.ts (Mercato, the US online marketplace for independent grocers, butchers,
// bakeries and specialty food shops; US only, USD). Prices are set per store. 1 credit on every tool. Rules the backend
// enforces and zod here does not: product_global takes exactly one of product_id or url. No zod `.default()`: the MCP
// SDK would post a defaulted field on every call.

const SITE =
  "Mercato (the US online marketplace for independent grocers, butchers, bakeries and specialty food shops; US only, prices in USD, set by each store)";
const BILL =
  "1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged. Usually 1-10 s; allow a client timeout of at least 120 s.";
const NO_CODES = "Mercato shows no UPC or SKU: store_product_id and product_id are the ids.";
const PRICE =
  "price (USD as a number, per price_unit: each, or lb for items sold by the pound), price_text (as the page writes it), price_unit, pricing_type (unit, pound, unitPound), price_per_lb (the store's price per pound for an item sold each by weight), estimated (a weighed item: the final price depends on its weight), on_sale, original_price, sale_price, original_price_text, sale_price_text, sale_offer, sale_limit, sale_ends_at";
const ITEM = `position, store_product_id (the input of get_mercato_product), product_id (the input of get_mercato_product_global), name, brand, url, image, ${PRICE}, net_weight, packaging_type, packaging_size, quantity_increment, minimum_quantity, quantity_unit, in_stock, not_available, organic, snap_eligible, national_shipping, claims, ingredients, store_id, store_slug, store_name`;
const STORE_ROW =
  "position, store_id, slug, name, type, neighborhood, address, phone, description, distance_text, distance_miles, order_minimum, order_minimum_text, delivery_fee (to the ZIP), delivery_fee_text, delivery_fee_with_mercato_green_text, shipping_fee_text, next_delivery, next_pickup, same_day_delivery, national_shipping, accepts_snap, rating, review_count, favorites, listings_count, url";

const zip = () =>
  z.string().min(5).max(10).describe("A 5-digit US ZIP code, e.g. '11201': the answer lists what Mercato shows a visitor in that ZIP.");
const store = () =>
  z.string().min(1).max(300).describe("A Mercato store slug (stores[].slug), e.g. 'sahadis', or a mercato.com/shop/... store link.");
const storeId = () =>
  z.string().min(1).max(9).describe("A Mercato store id (stores[].store_id or get_mercato_store_info store_id), e.g. '59'.");
const categoryId = () =>
  z.string().min(1).max(6).optional()
    .describe("A Mercato category id (get_mercato_categories categories[].category_id), e.g. '120' Pantry or '111' Meat. The ids are the same at every store.");
const page = (max: number, per: string) =>
  z.number().int().min(1).max(max).optional().describe(`Results page, 1-${max} (${per} a page).`);

export function registerMercatoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/mercato/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_mercato",
    `Search the stores on ${SITE} near a US ZIP for a product: the stores that list it, nearest first, 9 stores a page, each with up to 15 of its matching products priced at that store. Returns zip, query, category_id, page, total_stores, count, has_more, stores [{${STORE_ROW}, matching_products_total, products [{${ITEM}}]}], aisles [{category_id, name}], notes. ${NO_CODES} ${BILL}`,
    {
      zip: zip(),
      query: z.string().min(1).max(200).describe("What to look for across the stores near the ZIP, e.g. 'olive oil'."),
      category_id: categoryId(),
      page: page(40, "9 stores"),
    },
    post("search"),
  );

  server.tool(
    "get_mercato_stores",
    `The stores on ${SITE} that serve a US ZIP, nearest first, 9 a page: zip, page, total_stores, count, has_more, stores [{${STORE_ROW}}], notes. Store phone numbers and addresses are the stores' published business contacts. ${BILL}`,
    {
      zip: zip(),
      page: page(40, "9 stores"),
    },
    post("stores"),
  );

  server.tool(
    "get_mercato_store",
    `One store on ${SITE} by slug, as its page shows it: store_requested, store_matches, store_id, slug, name, type, neighborhood, address, phone, url, story_header, joined_mercato, hours, about [{name, entries}], order_minimum, order_minimum_text, delivery_fee_text, offer_text, listings_count, rating, review_count, favorites, next_pickup, same_day_delivery, accepts_snap, contains_discounted_products, temporarily_unavailable, aisles [{category_id, name, selected}], filters, products_total, products (the first 20: ${ITEM}), groupings [{grouping_type, name, total, products}] (Featured, Popular in My Area, New Items...), delivery_zips, notes. An unknown store is a charged 404. ${BILL}`,
    {
      store: store(),
    },
    post("store"),
  );

  server.tool(
    "get_mercato_store_products",
    `One store's products on ${SITE} with that store's prices, 20 a page: keywords, a category, a sort and paging. Returns store_requested, store_used {store_id, slug, name}, store_matches, query, category_id, category, sort, order, page, total, count, has_more, products [{${ITEM}}], subcategories [{category_id, name}], aisles, notes. An unknown store is a charged 404. ${NO_CODES} ${BILL}`,
    {
      store: store(),
      query: z.string().min(1).max(200).optional().describe("Keywords within the store, e.g. 'olive oil'. Without it: the store's catalogue (or the category's)."),
      category_id: categoryId(),
      sort: z.enum(["featured", "popularity", "price", "name"]).optional()
        .describe("featured, popularity, price or name. Without it: the site's own order (relevance for a query)."),
      order: z.enum(["asc", "desc"]).optional()
        .describe("asc or desc, with sort only (default: desc for featured and popularity, asc for price and name)."),
      page: page(250, "20 products"),
    },
    post("store-products"),
  );

  server.tool(
    "get_mercato_deals",
    `One store's discounted items on ${SITE} as its Discounted Items list shows them, 20 a page: store_requested, store_used, store_matches, grouping, page, total, count, has_more, products [{${ITEM}}] (original_price and sale_price as the page states them, the offer, its limit and end time), notes. An unknown store is a charged 404. ${BILL}`,
    {
      store: store(),
      page: page(250, "20 products"),
    },
    post("deals"),
  );

  server.tool(
    "get_mercato_product",
    `One store's listing of a product on ${SITE} by store product id: store_product_id_requested, store_product_id, product_id, name, brand, url, image, images, ${PRICE}, net_weight, quantity_increment, minimum_quantity, quantity_unit, in_stock, not_available, not_available_in_area, organic, snap_eligible, national_shipping, claims, description (its first sentences, at most 280 characters), description_truncated, ingredients, nutrition {servings_per_container, serving_size, calories, nutrients [{name, amount, daily_value}]} (null when the listing has none), favorites, seller {store_id, slug, name, type, neighborhood, address, phone, rating, review_count, url} (the store this listing belongs to), same_day_delivery, next_day_delivery, pickup, notes. An unknown id is a charged 404. ${NO_CODES} ${BILL}`,
    {
      store_product_id: z.string().min(1).max(200)
        .describe("A store product id (products[].store_product_id), e.g. '2898940': one store's listing of a product."),
    },
    post("product"),
  );

  server.tool(
    "get_mercato_product_global",
    `One product on ${SITE} as a visitor in a US ZIP sees it, by product id or link: zip, product_id_requested, product_id, name, brand, url, category, breadcrumbs [{name, category_id}], store_used (the store the site shows first for the ZIP), offer (that store's listing and price, as get_mercato_product returns it), other_stores_count, other_stores [{position, store_slug, store_name, store_product_id, rating, review_count, store_url}] (the other stores the page lists; send a store_product_id to get_mercato_product for that store's price), related_products [{${ITEM}}], notes. Other stores are listed, not priced here. A product no store near the ZIP lists is a charged 404. ${BILL}`,
    {
      product_id: z.string().min(1).max(12).optional().describe("A Mercato product id (products[].product_id), e.g. '55043': the product across stores. Send this or url."),
      url: z.string().min(1).max(400).optional().describe("Or a mercato.com/item/<name>/<id> product link, instead of product_id."),
      zip: zip(),
    },
    post("product-global"),
  );

  server.tool(
    "get_mercato_categories",
    `One store's categories on ${SITE} in three levels, with the store's item count in each: store_id, total_items, count, node_count, categories [{category_id, name, count, subcategories [...]}], filters [{name, count, options [{filter_id, name, description, count}]}], snap_eligible, notes. category_id is the input of get_mercato_store_products and search_mercato. ${BILL}`,
    {
      store_id: storeId(),
    },
    post("categories"),
  );

  server.tool(
    "get_mercato_store_reviews",
    `One store's reviews on ${SITE} newest first, 20 a page: store_id, store_matches, total, page, count, has_more, reviews [{position, review_id, rating (1-5), comment, posted_at, posted_ago, likes, reply_count}], notes. Reviewer names, initials, photos and home towns are not returned. An unknown store is a charged 404. ${BILL}`,
    {
      store_id: storeId(),
      page: page(250, "20 reviews"),
    },
    post("store-reviews"),
  );

  server.tool(
    "get_mercato_store_info",
    `One store's published business details on ${SITE} by slug or id: store_requested, store_matches, store_id, slug, name, type, status, description, story_header, address {line1, city, state, zip, country, full}, phone, phone_international, rating, review_count, favorites, logo, url, delivery_zips, featured_products [{name, product_id, url}], notes. An unknown store is a charged 404. ${BILL}`,
    {
      store: z.string().min(1).max(300).describe("A Mercato store slug (e.g. 'sahadis'), its store id (e.g. '59') or a mercato.com/shop/... store link."),
    },
    post("store-info"),
  );

  server.tool(
    "get_mercato_delivery_slots",
    `One store's delivery and pickup windows on ${SITE} for the next 30 days, as offered to a visitor in a US ZIP (nothing is booked): zip, store_id, store_requested, store_matches, store_name, store_address, time_zone, start_date, end_date, max_days, order_minimum, delivery_in_range, pickup_in_range, shipping_in_range, delivery_available, pickup_available, shipping_available, curbside_pickup, delivery_slots_available, pickup_slots_available, delivery [{date, windows [{start_hour, slots, delivery_fee, delivery_fee_text, original_delivery_fee_text, fee_discounted}]}], pickup [{date, windows [{start_hour, slots}]}], notes. ${BILL}`,
    {
      store_id: storeId(),
      zip: zip(),
    },
    post("delivery-slots"),
  );
}
