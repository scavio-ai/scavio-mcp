import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/onbuy.ts: OnBuy (www.onbuy.com), a UK online marketplace where business sellers list
// their products. Two storefronts (OB_COUNTRIES): gb (GBP, the default) and ie (EUR, its own listings). Four tools, 1
// credit each. search / category / brand: 60 items a page (OB_PER_PAGE), page 1 to 10 (OB_MAX_PAGE), sorts OB_SORTS
// (relevance = default), filters sent back from facets: brand_ids (up to 10, OB_MAX_BRANDS; not on brand), category_id
// (not on category), condition, min_price / max_price, min_rating 2 to 5, delivery_days 1 / 3 / 5, hot, features (up to
// 10, OB_MAX_FEATURES). Where the site shows "600+", total is null and total_label carries the text: the most the site
// lists for one request, never a count. product: product_id or url (both is a 400), optional condition. Rules the
// backend enforces and zod here does not: country and sort aliases (uk = gb ...); query at most 15 words and plain
// words; category as slug~c<id>, an id or a link; brand as a page name or link; a link's storefront must agree with
// country; min_price not above max_price. An unknown category, brand page or product is a charged 404. One backend
// time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "price_asc", "price_desc"] as const;
const CONDITIONS = ["new", "refurbished"] as const;

const SITE = "OnBuy, a UK online marketplace where business sellers list their products";
const MARKETS =
  "Storefronts: gb (the United Kingdom, GBP, the default) and ie (Ireland, EUR, with its own listings). A link on /gb/ or /ie/ sets the storefront by itself.";
const PRICES =
  "Prices are as shown on onbuy.com, in GBP (or EUR with country ie): was_price and saving_label are the site's own previous price and saving label, returned where the site shows them. Savings are never computed.";
const ITEM =
  "{product_id, listing_id, sku, name, brand, url, image, price, was_price, saving_label, condition, condition_label, delivery_label, free_delivery, delivery_price, rating, badges, has_options, category_path, category_ids}";
const LISTING_RETURNS = `Returns store, country, currency, site, query, category, category_id, brand, brand_id, name, breadcrumb, url, page, per_page, sort, filters, total, total_label, pages, count, has_next_page, items [${ITEM}], facets [{name, param, values [{name, value, count, selected}]}], price_range, notes.`;
const LISTING_LIMITS =
  'Up to 60 items a page and at most 10 pages. total is the site\'s own figure where it shows an exact one; where the site shows "600+", total is null and total_label carries the text as shown: that is the most the site lists for one request, not a count of matching products. rating is the item\'s stars (the site shows no review count on results); badges are the site\'s own (e.g. Hot). facets are the site\'s filters for the listing with their counts as shown: send a value back in the field its param names. price_range is the site\'s own price span for the listing.';
const NEXT = "Send items[].url or items[].product_id to get_onbuy_product for every seller's offer, the condition tabs and the rating breakdown.";
const TIME = "Usually 1 to 5 s; allow 30 s.";
const SLOW = "Allow a client timeout of at least 30 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with OnBuy.";

const country = z.string().min(2).max(30).optional()
  .describe("The storefront: gb (the United Kingdom, GBP, the default; uk is accepted) or ie (Ireland, EUR, with its own listings). A link on /gb/ or /ie/ sets it by itself; leave it out then, or send the same one.");
const page = z.number().int().min(1).max(10).optional()
  .describe("Page number, 1 (default) to 10; 60 items a page.");
const sort = z.enum(SORTS).optional()
  .describe("relevance (default, the site's own order), price_asc or price_desc.");
const brandIds = z.array(z.string().min(1).max(12)).max(10).optional()
  .describe("Up to 10 brand ids as the Brand facet gives them (facets[].values[].value where param is brand_ids, e.g. 4032 for Tefal); several list any of those brands.");
const categoryId = z.string().min(1).max(12).optional()
  .describe("A category id as the Category facet gives it (facets[].values[].value where param is category_id, e.g. 2584 for Kettles).");
const filterFields = {
  condition: z.enum(CONDITIONS).optional()
    .describe("new or refurbished: only products in that condition."),
  min_price: z.number().min(0).max(1000000).optional()
    .describe("Lowest price, in the storefront's currency (GBP, or EUR with country ie)."),
  max_price: z.number().min(0).max(1000000).optional()
    .describe("Highest price, in the storefront's currency; not below min_price."),
  min_rating: z.number().int().min(2).max(5).optional()
    .describe("2 to 5: products rated that many stars and up."),
  delivery_days: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional()
    .describe("1 (next day), 3 (within 3 days) or 5 (within 5 days), as the Delivery Time facet offers them."),
  hot: z.boolean().optional()
    .describe("true: only products the site tags Hot."),
  features: z.array(z.string().min(3).max(30)).max(10).optional()
    .describe("Up to 10 feature values as a feature facet gives them (facets[].values[].value where param is features, e.g. 1-122 for the colour Black); several are combined."),
};

export function registerOnbuyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/onbuy/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_onbuy",
    `One page of ${SITE} search results for keywords, in the site's own order or sorted by price, optionally narrowed by the site's own filters (brand, category, condition, price, stars, delivery time, Hot and features such as colour or material), with the site's filters and their counts. Each product with its id, listing id, OnBuy product code, name, brand, link, image, price, was price and saving label as shown, condition, delivery label, stars, badges and category path. ${MARKETS} ${LISTING_RETURNS} ${LISTING_LIMITS} A search that matches nothing with the chosen filters is an empty page (charged). ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box, up to 15 words, e.g. kettle, wireless headphones or lego star wars."),
      country,
      page,
      sort,
      brand_ids: brandIds,
      category_id: categoryId,
      ...filterFields,
    },
    post("search"),
  );

  server.tool(
    "get_onbuy_category",
    `One category of ${SITE} (e.g. Kettles, Headphones, Toy Building Sets) by its name, id or link: the products the category page shows, with the same fields as search_onbuy, in the site's own order or sorted by price, optionally narrowed by the site's own filters, with the category name, its breadcrumb and the site's filters with their counts. ${MARKETS} ${LISTING_RETURNS} ${LISTING_LIMITS} An unknown category is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(500)
        .describe("A category as the site names it (slug~c<id>, e.g. kettles~c2584 or headphones~c3241), its id (e.g. 2584), or an OnBuy category link such as https://www.onbuy.com/gb/kettles~c2584/. A product's breadcrumb[].category gives them; a top-level department without ~c<id> lists no products."),
      country,
      page,
      sort,
      brand_ids: brandIds,
      ...filterFields,
    },
    post("category"),
  );

  server.tool(
    "get_onbuy_brand",
    `One brand's page on ${SITE} (e.g. Sony, LEGO, Russell Hobbs) by its page name or link: the products the brand page shows, with the same fields as search_onbuy, in the site's own order or sorted by price, optionally narrowed by the site's own filters (category, condition, price, stars, delivery time, Hot, features), with the brand's name and id and the site's filters with their counts. ${MARKETS} ${LISTING_RETURNS} ${LISTING_LIMITS} An unknown brand page is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      brand: z.string().min(1).max(300)
        .describe("A brand page name as the site's brand links give it (e.g. sony, russell-hobbs or lego) or an OnBuy brand link such as https://www.onbuy.com/gb/brands/sony/. A product's brand_page gives it."),
      country,
      page,
      sort,
      category_id: categoryId,
      ...filterFields,
    },
    post("brand"),
  );

  server.tool(
    "get_onbuy_product",
    `One product of ${SITE} by its id or link: name, OnBuy product code, brand and brand page, GTIN, MPN, category path, the buy box (condition, stock label, price, was price and saving label as shown, delivery, returns, cashback label, the selling store with its orders figure and stars), the condition tabs with their "from" prices, every seller the site lists for the condition with the store, its stars and reviews figure as shown, dispatch country, warranty, returns, price, delivery charge, estimated delivery, total and the site's Recommended tag, the option selectors, the rating with its count and breakdown by stars, features, details and tags. ${MARKETS} Returns store, country, currency, site, product_id, sku, name, url, brand, brand_page, image, gtin, mpn, category_path, breadcrumb [{name, url, category, category_id}], condition, conditions [{condition, label, from_price, from_label, selected, url}], price, was_price, saving_label, price_valid_until, stock_label, availability, delivery_label, free_delivery, delivery_price, delivery_line, returns, cashback_label, seller {name, store_url, name_withheld, orders_label, professional_seller, rating}, sellers_count, offers [{listing_id, seller, seller_rating, seller_reviews_label, professional_seller, dispatched_from, condition, condition_notes, warranty, returns, free_returns, price, delivery_label, free_delivery, delivery_price, delivery_estimate, total, recommended}], options [{name, values [{value, selected, available}]}], rating {average, count, breakdown}, features, details, tags, notes. price is the buy box price of the shown condition; send condition refurbished for the refurbished sellers. Sellers are business stores; store names that read like a person's name are withheld (name null, name_withheld true). Review texts are not returned. An unknown product is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      product_id: z.string().min(1).max(20).optional()
        .describe("The product id as items[].product_id gives it, e.g. 134388985 (the number after ~p in a product link). Send product_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("An OnBuy product link as items[].url gives it, e.g. https://www.onbuy.com/gb/p/sony-wh-1000xm6-noise-canceling-wireless-headphones-black~p134388985/ (the link's storefront, /gb/ or /ie/, is used). Send url or product_id."),
      condition: z.enum(CONDITIONS).optional()
        .describe("new (default) or refurbished: the buy box and the sellers of that condition, as the product's conditions[] tabs list them."),
      country,
    },
    post("product"),
  );
}
