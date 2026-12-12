import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/woot.ts: Woot! (woot.com, the daily deals shop), US only, USD, no country param.
// 1 credit on every tool. No keyword search (the site has none): browse with category, events and event. category: 12
// offers a page (WOOT_PAGE_SIZE), page 1 to 500 (WOOT_MAX_PAGE), sorts bestselling (default), discount, newest, price_asc,
// price_desc. clearance: the first 24 clearance offers + the site's total, no paging. Rules the backend enforces and zod
// here does not: category also takes aliases (sports, tech, pc ...); sort aliases (bs, newest_first, price_low_to_high ...);
// slugs are lowercase letters, digits and single hyphens, at most 200 characters; offer / event take exactly one of slug
// or url; a link must be https on woot.com or a Woot category host (www, home, electronics, computers, tools, sport,
// grocery, sellout, shirt) with /offers/<slug> (offer) or /plus/<slug> (event); subcategory all = the whole category. A
// subcategory the category does not list is a charged 404 naming the ones it does; an offer or event Woot does not have
// is a charged 404. Two backend time constants: TIME (offer, event, clearance) and TIME_LISTING (category, events).
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "Woot! (woot.com, the daily deals shop)";
const MARKET = "Woot! sells in the US only: prices in USD.";
const PRICES =
  'Prices are as shown by Woot: the price asked now and the price Woot labels "Reference Price", which Woot says may not be the prevailing market price. Savings are never computed; discount is the site\'s own text.';
const NO_SEARCH = "Keyword search does not exist on Woot: browse with get_woot_category, get_woot_events and get_woot_event.";
const TIME = "Usually 2 to 18 s; allow 60 s.";
const TIME_LISTING = "Usually 8 to 40 s; allow 150 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Woot or Amazon.";

const CATEGORIES = ["home", "electronics", "computers", "tools", "sport", "grocery"] as const;
const SORTS = ["bestselling", "discount", "newest", "price_asc", "price_desc"] as const;

const category = z.enum(CATEGORIES)
  .describe("home (Home & Kitchen), electronics, computers, tools (Tools & Garden), sport (Sports & Outdoors) or grocery (Grocery & Household). Clearance has its own tool, get_woot_clearance.");

export function registerWootTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/woot/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_woot_offer",
    `One offer of ${SITE} by its slug or link, Shirt shop offers included: title, category, the sale it belongs to, the price asked now and the reference price with the site's discount text, every item of the offer (color, size or model) with its ASIN, SKU, price, reference price, quantity figure, availability, warranty and the Amazon rating summary Woot shows, the per-customer purchase limit, condition and other attributes, sold-out state, time left, shipping methods with the estimated delivery, features, specs and images. purchase_limit is the limit Woot shows; available_quantity and items[].quantity are the site's own quantity figures, capped at the purchase limit in our checks, so they are not stock counts. ${MARKET} Returns store, country, currency, requested, id, slug, url, site, title, category, event, sold_out, price, price_max, reference_price, discount, purchase_limit, available_quantity, attributes, options, time_left, shipping, shipping_offers, fulfilled_by_amazon, item_count, items [{id, asin, sku, attributes, price, reference_price, discount, quantity, available, warranty, rating}], features, warranty, shipping_note, specs, images, notes. ${PRICES} An offer Woot does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      slug: z.string().min(1).max(220).optional()
        .describe("The last part of an offer link: items[].slug of get_woot_category, get_woot_clearance or offers[].slug of get_woot_event, e.g. thrustmaster-sol-r1-flight-joystick-10. Send slug or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an offer link, e.g. https://electronics.woot.com/offers/thrustmaster-sol-r1-flight-joystick-10."),
    },
    post("offer"),
  );

  server.tool(
    "get_woot_event",
    `One sale (event) of ${SITE} by its slug or link, such as a brand sale or a holiday sale: its title, teaser and end text, and every offer in it in the site's order, sold-out ones included, with its price or price range, reference price, discount text and sold-out flag. A tile that is a sale of its own has event_slug instead of slug: send it back to get_woot_event. ${MARKET} Returns store, country, currency, requested, slug, url, site, title, teaser, ends, count, sold_out_count, offers [{slug, event_slug, url, title, price, price_max, reference_price, discount, sold_out, image}], notes. Send offers[].slug to get_woot_offer. ${PRICES} An event Woot does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      slug: z.string().min(1).max(220).optional()
        .describe("The last part of an event link: events[].slug of get_woot_events, or event.slug of get_woot_offer, e.g. super-awesome-holiday-gaming-sale. Send slug or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an event link, e.g. https://sport.woot.com/plus/smartwool-socks-apparel."),
    },
    post("event"),
  );

  server.tool(
    "get_woot_clearance",
    `Woot! Clearance on ${SITE}: the first 24 clearance offers in the site's order with the site's total count (no further pages), each with its price, the Amazon rating summary Woot shows, its condition text and the Fulfilled by Amazon label, plus the featured deal of the day with its price range and time left. No input. ${MARKET} Returns store, country, currency, category, category_name, total, count, items [{id, slug, url, title, price, rating, fulfilled_by_amazon, notes, image}], today {title, url, slug, event_slug, price, price_max, time_left, teaser}, notes. Send items[].slug to get_woot_offer for the reference price, items, limits and the delivery estimate. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {},
    post("clearance"),
  );

  server.tool(
    "get_woot_category",
    `One page of a ${SITE} category or subcategory listing: 12 offers a page in one of the site's five sorts (Bestselling, Discount %, Newest First, price low to high or high to low) with the site's total and page count; each offer with its price and price range, reference price, conditions, variant count, sold-out flag, end time and the sale it belongs to, plus the category's subcategories. ${NO_SEARCH} ${MARKET} Returns store, country, currency, category, category_name, subcategory, subcategory_name, sort, sorts, page, page_size, pages, total, count, items [{id, slug, url, site, title, price, price_max, reference_price, reference_price_max, conditions, variant_count, sold_out, ends_at, event, image}], subcategories [{slug, name}], notes. Send items[].slug to get_woot_offer, items[].event.slug to get_woot_event. ${PRICES} A subcategory the category does not list is a charged 404 naming the ones it does. ${TIME_LISTING} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category,
      subcategory: z.string().min(1).max(120).optional()
        .describe("A subcategory slug as get_woot_category or get_woot_events lists it (subcategories[].slug), e.g. headphones; all (the default) is the whole category."),
      sort: z.enum(SORTS).optional()
        .describe("bestselling (default, the site's Bestselling), discount (Discount %), newest (Newest First), price_asc or price_desc."),
      page: z.number().int().min(1).max(500).optional()
        .describe("Page of 12 offers, 1 to 500 (default 1)."),
    },
    post("category"),
  );

  server.tool(
    "get_woot_events",
    `The sales (events) running now in one ${SITE} category with their end times, the category's featured deal of the day with its price, reference price, conditions and rating, and the category's subcategories. ${MARKET} Returns store, country, currency, category, category_name, count, events [{slug, url, site, title, subtitle, type, ends_at, image}], today {ends_at, sold_out, offers [{slug, event_slug, url, title, price, price_max, reference_price, conditions, rating, ends_at, image}]}, subcategories [{slug, name}], notes. Send events[].slug to get_woot_event, subcategories[].slug with the category to get_woot_category. ${PRICES} ${TIME_LISTING} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category,
    },
    post("events"),
  );
}
