import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/dhgate.ts: DHgate (dhgate.com), the cross-border wholesale and retail marketplace.
// One site, DHgate's English site, prices in US dollars as shown for the ship_to country (us by default; 192 ship-to
// codes, uk for the United Kingdom, gb accepted); DHgate's sites in other languages are not served. Three tools, 1
// credit each. Rules the backend enforces and zod here does not: search needs query, category_id or both; query needs
// a letter or digit; prices take at most 2 decimals and min_price is not above max_price; ship_to and ship_from must be
// on DHgate's lists; product takes exactly one of item_code or url, store exactly one of store_id or url (links on
// dhgate.com only). A page above 75 on search is a refused 400 naming the 3,000-result cap. An item or store DHgate
// does not have is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SITE = "DHgate (dhgate.com), the cross-border wholesale and retail marketplace";
const MARKET =
  "DHgate's English site: prices in US dollars as shown on DHgate for the ship_to country (us by default); DHgate's sites in other languages are not served.";
const PRICES =
  "Prices are as shown on DHgate; savings are never computed. new_buyer_price (DHgate's price for an account's opening order) and member_price (a promotion price for DHgate members) are separate fields, never returned as price.";
const DATA =
  "Sellers are business storefronts: the store name, id and link as DHgate shows them. Reviewer names, ids, avatars and countries are never returned, and review photos are counted, not returned. Coupon codes, visitor ids and internal hashes are never returned.";
const TIME = "Usually 2 to 20 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with DHgate.";
const ROW =
  "item_code, url, title, image, ad, price {min, max}, price_text, new_buyer_price, member_price, price_before_discount, discount_percent, promotion_starts_at, promotion_ends_at, unit, min_order {quantity, text}, free_shipping, seller_coupons, rating, review_count, feedback_percent, recently_sold, recently_sold_text, store {name, id, url}";

const SORTS = ["best_match", "bestselling", "price_asc", "price_desc", "newest", "top_rated"] as const;

const shipTo = () =>
  z.string().regex(/^[A-Za-z]{2}$/).optional()
    .describe("Ship-to country, a two-letter code from DHgate's ship-to list of 192 countries and regions, e.g. us (default), ca, uk (the United Kingdom; gb is accepted), de, au. Prices and shipping are as DHgate shows them for that destination; the currency stays US dollars.");
const code = (re: RegExp, max: number) => z.union([z.string().regex(re), z.number().int().positive().max(max)]);

export function registerDhgateTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/dhgate/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_dhgate",
    `Items on ${SITE}, for the words typed and the category chosen, shipped to the country chosen, with DHgate's filters (a price range in US dollars, Free Shipping, 4 & Up, Buyers' Picks, Free Samples, Customizable, Ship From, minimum order) and its 6 sorts (best match, bestselling, price up or down, recently listed, customer review): 40 results a page plus the ads the page mixes in (ad true), pages 1 to 75 (DHgate pages through at most 3,000 results per search), with the result count the page shows and the category, brand, attribute, related keyword and Ship From facets. ${MARKET} Returns site, language, currency, ship_to, query, category_id, min_price, max_price, free_shipping, rating_4_up, buyers_picks, free_samples, customizable, ship_from, max_min_order, sort, page, total, total_reachable, page_count, has_more, url, count, items [{${ROW}}], facets {categories [{id, name, count, selected, children}], brands, attributes [{name, values [{name, count}]}], related_keywords, ship_from [{code, name}]}, notes. items come in the order DHgate shows them. price is the price range per unit (unit) the card shows; price_before_discount is the range the card shows struck through on a promotion row, and discount_percent and the promotion window (DHgate's China time, UTC+8) are as the card shows them. A row with new_buyer_price has price null. min_order is the minimum order as shown with its quantity. recently_sold is set where the card shows an exact count; recently_sold_text is the figure as shown (e.g. 1.4K+, with recently_sold null). total is the result count the page shows; total_reachable and page_count are what DHgate pages through. facets.categories carry the ids to send back as category_id, facets.ship_from the Ship From codes the page offers for the search and ship_to. Send items[].item_code to get_dhgate_product for tiers, options, shipping and reviews, and store.id to get_dhgate_store. ${PRICES} ${DATA} A page above 75 is a refused 400: narrow the search (category, filters, price) to reach more items; a page past page_count answers an empty list with a note. Not offered: DHgate's sites in other languages, search inside a store, coupons, app or mobile prices. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into DHgate's search box, e.g. led strip lights. Send query, category_id or both."),
      category_id: code(/^(?:\d{3}){1,4}$/, 999999999999).optional()
        .describe("A DHgate category id as facets.categories lists it, sent as a string to keep its leading zeros (3, 6, 9 or 12 digits), e.g. 117 (Lights & Lighting), 130001 (Hair Wigs) or 105005019 (Cell Phone Earphones). Default: all categories."),
      ship_to: shipTo(),
      min_price: z.number().min(0).max(1000000).optional()
        .describe("Lowest price in US dollars, up to 2 decimals (DHgate's price filter)."),
      max_price: z.number().positive().max(1000000).optional()
        .describe("Highest price in US dollars, up to 2 decimals."),
      free_shipping: z.boolean().optional().describe("true: Free Shipping items only."),
      rating_4_up: z.boolean().optional().describe("true: items rated 4 stars and up (DHgate's 4 & Up filter)."),
      buyers_picks: z.boolean().optional().describe("true: DHgate's Buyers' Picks filter."),
      free_samples: z.boolean().optional().describe("true: DHgate's Free Samples filter."),
      customizable: z.boolean().optional().describe("true: DHgate's Customizable filter."),
      ship_from: z.string().regex(/^[A-Za-z]{2}$/).optional()
        .describe("DHgate's Ship From filter, the warehouse country: a code facets.ship_from lists for the search and ship_to, e.g. us or cn for US orders, de for German orders. Default: every warehouse."),
      max_min_order: z.number().int().min(1).max(1000000).optional()
        .describe("Items whose minimum order is at most this many units (DHgate's Min. Order filter)."),
      sort: z.enum(SORTS).optional()
        .describe("best_match (default, DHgate's own order), bestselling, price_asc, price_desc, newest (Recently Listed) or top_rated (Customer Review)."),
      page: z.number().int().min(1).max(75).optional()
        .describe("Page, 1-75, 40 results a page plus the ads the page mixes in (default 1). DHgate pages through at most 3,000 results per search."),
    },
    post("search"),
  );

  server.tool(
    "get_dhgate_product",
    `One item on ${SITE} by its item code or link, priced and shipped for the ship_to country: the item code and the canonical item code DHgate's own link names, title, category path, availability, unit, lot size and order unit, minimum and maximum order, sold count, the price range across options and tiers, the quantity price tiers with the pre-discount and tax-included figures where shown, the promotion and its window, the options with their values, every specification, the shipping line (method, cost, free shipping, delivery days and dates as shown), the return window, images, the store with its feedback and transactions, the rating with its breakdown and the reviews the page carries. ${MARKET} Returns site, language, currency, requested, item_code, canonical_item_code, url, canonical_url, title, category {id, name, path}, ship_to, availability, sold_out, unit, unit_plural, lot_size, order_unit, min_order, max_order, sold_count, sold_text, price_range, price_range_before_discount, discount_percent, new_buyer_price_shown, promotion {name, starts_at, ends_at}, price_tiers [{min_quantity, max_quantity, price, price_before_discount, new_buyer_price, price_incl_tax}], tiers_option, options [{name, values [{name, image}]}], specifications [{name, value}], features, shipping {to_country, from_country, ships_from, can_deliver, method, free_shipping, cost, cost_text, delivery_days, estimated_delivery}, return_policy {days, method}, images, store {name, id, url, feedback_percent, transactions, product_count, open_since, location}, rating, review_count, rating_breakdown, reviews [{rating, date, text, options, helpful_count, photo_count}], review_pages, notes. price_tiers are the quantity tiers the page lists for the option it loads (tiers_option): the price per order unit for each quantity band; prices for other options show on DHgate once an option is chosen and are not part of the answer. order_unit is lot when the item is sold in lots of lot_size units (unit_plural): tier prices, min_order and max_order then count lots and are never divided. price_incl_tax is set where DHgate gives a tax-included figure for the destination. A tier with new_buyer_price has price null. canonical_item_code can differ from item_code when DHgate groups duplicate listings. can_deliver false: DHgate shows no shipping to that country for this item. reviews are the reviews the page carries (up to 20; review_pages counts DHgate's review pages). ${PRICES} ${DATA} An item DHgate does not have is a charged 404. Not offered: a price per option, more reviews than the product page carries, similar products. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      item_code: code(/^[1-9]\d{5,11}$/, 999999999999).optional()
        .describe("items[].item_code of search_dhgate: the number in a DHgate product link (6 to 12 digits), e.g. 1044406541. Send item_code or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on dhgate.com: a /product/ address ending in the item code and .html (items[].url of search_dhgate)."),
      ship_to: shipTo(),
    },
    post("product"),
  );

  server.tool(
    "get_dhgate_store",
    `One store on ${SITE} by its store id or link: the store's name, positive feedback, transactions, location, the date it opened and DHgate's service scores as the store page shows them, with its Top Selling list, 24 items a page in DHgate's order, as shown for the United States. Returns site, language, currency, store_id, page, store {id, name, url, feedback_percent, transactions, location, open_since, service_scores [{name, value}]}, total, page_count, has_more, url, count, items [{item_code, url, title, image, discount_percent, price {min, max}, price_text, unit, recently_sold, recently_sold_text}], notes. price is the range per unit (unit) the card shows and discount_percent the discount the card shows; recently_sold is set where the card shows an exact count, recently_sold_text is the figure as shown (e.g. 1.4K+). total is the product count the page shows and page_count the pages it makes at 24 a page; a page the store does not have answers an empty list with a note. Send items[].item_code to get_dhgate_product for the full item. ${PRICES} ${DATA} A store DHgate does not have is a charged 404. Not offered: search inside a store, coupons. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      store_id: code(/^[1-9]\d{3,11}$/, 999999999999).optional()
        .describe("store.id of search_dhgate or get_dhgate_product (4 to 12 digits), e.g. 21866484. Send store_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a store link on dhgate.com: a /store/ address with the store id (store.url of search_dhgate)."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page, 1-500, 24 items a page (default 1); page_count gives the store's last page."),
    },
    post("store"),
  );
}
