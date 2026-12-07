import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/curtsy.ts: Curtsy (curtsyapp.com, the US women's clothing resale app; US listings,
// USD). 1 credit per tool, except get_curtsy_product with include_comments (2; 1 when the comments do not answer,
// comments_read false). Rules the backend enforces and zod here does not: product and similar need one of id or url;
// collection needs id and slug, or url; filter values must be Curtsy's own (unknown values are a 400, not charged).
// No zod `.default()`: the MCP SDK would post a defaulted field on every call. Values are as shown by Curtsy.

const SORTS = ["featured", "recent", "popularity", "price_asc", "price_desc"] as const;
const SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "1X", "2X", "3X", "4X", "5X", "XXS petite", "XS petite", "S petite", "M petite", "L petite", "XL petite"];
const SHOE_SIZES = ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "10.5", "11", "11.5", "12", "12.5", "13", "13.5"];
const PANT_SIZES = ["XS", "S", "M", "L", "XL", "23", "24", "25", "26", "27", "28", "29", "30", "31", "32", "33", "34"];
const COLORS = ["black", "gray", "white", "silver", "gold", "tan", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink"];
const OCCASIONS = ["gameday", "gala", "prom", "wedding", "cocktail party", "work / interview", "day party", "vacation"];
const FORMALITIES = ["casual", "semi-formal", "business casual", "very formal"];
const LENGTHS = ["mini", "knee", "midi", "maxi", "hi-lo"];
const SLEEVES = ["strapless", "spaghetti straps", "sleeveless", "short", "3/4", "long"];

const BILL = "Failed calls and refused inputs are not charged; a not-found is charged.";
const ONE = `1 credit. ${BILL}`;
const SLOW = "Allow a client timeout of at least 180 s.";
const SITE = "Curtsy (curtsyapp.com, the US women's clothing resale app; US listings, USD; data as shown by Curtsy).";
const PRICES = "price, price_with_fees (the price with Curtsy's buyer fee, as shown by Curtsy), retail_price (the original retail price as entered on the listing), shipping_price";
const ROW = `position, id (the input of get_curtsy_product and get_curtsy_similar), title, url, brand, size, size_category, nwt, ${PRICES}, free_shipping, loves, posted_at, posted_ago, image, image_count, seller_id (the input of get_curtsy_closet and get_curtsy_seller_reviews), badges {hot, steal, new, just_listed}, price_drop {percent, amount} (when Curtsy shows its price-drop badge), attributes (keyword-search listings: category levels, color, sleeve, length, formality, occasion, season, style, tags), withheld`;
const LIST = `page, page_size (24), count, has_more, items [{${ROW}}], notes. Curtsy shows no result totals: has_more is true when a page came back full or nearly full (20+), because Curtsy leaves out listings that sold or were hidden after the page was built, so a page that is not the last can hold a few under 24`;
const SELLER_STATS = "seller {seller_id, joined, last_seen, sales, purchases, positive_ratings, time_to_ship, response_time, loves, item_count, review_count, closet_url}";
const PRIVACY = "Sellers are private individuals: only the seller id and the closet's public stats are returned, never a name, handle, photo, birthday, location, bio or body measurement; text that names a person is withheld.";
const NOT_SOLD = "Listings for sale only: sold listings and sold prices are not shown on Curtsy without an account.";

const listOf = (values: readonly string[], description: string) =>
  z.union([z.string().min(1).max(200), z.array(z.string().min(1).max(40)).min(1).max(6)]).optional()
    .describe(`${description} One value, a list or a comma-separated string: ${values.join(", ")}.`);
const sort = z.enum(SORTS).optional().describe("featured (default), recent, popularity, price_asc or price_desc (Curtsy's own sorts).");
const page = z.number().int().min(1).max(100).optional().describe("Page (1-100), 24 listings per page.");
const filters = {
  size: listOf(SIZES, "Clothing size. On a footwear category it is sent as a shoe size and on bottoms (pants, jeans, skirts, shorts) as a pant size, the way Curtsy filters them."),
  shoe_size: listOf(SHOE_SIZES, "Shoe size (footwear)."),
  pant_size: listOf(PANT_SIZES, "Pant size (bottoms)."),
  color: listOf(COLORS, "Color."),
  price_min: z.number().min(0).max(100_000).optional().describe("Lowest listing price, US dollars."),
  price_max: z.number().min(0).max(100_000).optional().describe("Highest listing price, US dollars."),
  nwt: z.boolean().optional().describe("true: new with tags only."),
  free_shipping: z.boolean().optional().describe("true: listings with free shipping only."),
  occasion: listOf(OCCASIONS, "Occasion."),
  formality: listOf(FORMALITIES, "Formality."),
  length: listOf(LENGTHS, "Length."),
  sleeve: listOf(SLEEVES, "Sleeves."),
};
const FILTERS = "Filters: size, shoe_size, pant_size, color, price_min, price_max, nwt, free_shipping, occasion, formality, length, sleeve";
const itemRef = {
  id: z.string().min(1).max(20).optional().describe("A Curtsy listing id (items[].id, 10 letters and digits), e.g. XKLVmgckr0. Send id or url."),
  url: z.string().min(1).max(400).optional().describe("A Curtsy listing link (https://curtsyapp.com/item/<title>/<id>), instead of id."),
};
const sellerId = z.string().min(1).max(200)
  .describe("A Curtsy seller id (items[].seller_id, seller.seller_id; 10 letters and digits), e.g. 0C7Dv1HWNQ, or a closet link (https://curtsyapp.com/closet/<id>).");

export function registerCurtsyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/curtsy/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_curtsy",
    `Search the listings for sale on ${SITE} Keywords as typed in the Curtsy search box (a brand name opens that brand's listings), with sort and page, optionally within a category (path) or brands (brand_id). ${FILTERS}. Returns country, currency, query, page_type (search, or brand when the words are a brand), redirected_to (the Curtsy page the search opens), brand, category, brand_id, sort, filters, ${LIST}. Keyword-search rows carry price, shipping_price and attributes; price_with_fees and retail_price come from get_curtsy_product. ${NOT_SOLD} ${PRIVACY} ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(120).describe("Keywords, as typed in the Curtsy search box. Example: red dress."),
      category: z.string().min(1).max(200).optional()
        .describe("Restrict to a category: its path as get_curtsy_categories spells it (categories[].path), e.g. footwear or \"clothing > dresses, jumpsuits & sets > dress\"."),
      brand_id: z.union([z.string().min(1).max(60), z.array(z.string().min(1).max(20)).min(1).max(5)]).optional()
        .describe("Restrict to brands: up to 5 Curtsy brand ids (brands[].id of get_curtsy_brands), e.g. atwxW4EuDt."),
      page,
      sort,
      ...filters,
    },
    post("search"),
  );

  server.tool(
    "get_curtsy_product",
    `One Curtsy listing by id or link: country, currency, requested_id, id, url, title, brand {id, name, route}, category {id, name, route}, size, size_category, condition, nwt, color, description, ${PRICES}, buyer_fee (as shown by Curtsy), discount_percent, badges [{type, value}] (new, trending, great_deal / good_deal, cart_adds; as shown by Curtsy), offers_allowed, sold, available, availability, item_condition, loves, listed_ago, images, image_count, ${SELLER_STATS}, withheld, notes. include_comments adds comments [{type, text, date}] (who wrote them is never returned) and comments_read. Prices are US dollars as shown by Curtsy; Scavio computes no saving. An unknown id is a charged 404. ${PRIVACY} 1 credit; 2 with include_comments (1 when the comments do not answer, comments_read false). ${BILL} ${SLOW}`,
    {
      ...itemRef,
      include_comments: z.boolean().optional().describe("true: add the listing's comments (type, text and date only; 2 credits)."),
    },
    post("product"),
  );

  server.tool(
    "get_curtsy_similar",
    `The listings Curtsy shows as similar to one listing (by id or link; up to about 50, for sale only): country, currency, id, count, items [{${ROW}}], notes. Prices are US dollars as shown by Curtsy. ${PRIVACY} ${ONE} ${SLOW}`,
    itemRef,
    post("similar"),
  );

  server.tool(
    "get_curtsy_brand",
    `One brand's listings on Curtsy by route, name or brand link, optionally within a category, with sort, page and filters. ${FILTERS}. Returns country, currency, brand {id, name, route, url}, category, size_filter, sort, filters, ${LIST}. On the largest brands Curtsy can take over a minute to sort by price: such a request ends in an uncharged 502 (recent, popularity and featured answer in seconds). An unknown brand is a charged 404. ${NOT_SOLD} ${PRIVACY} ${ONE} ${SLOW}`,
    {
      brand: z.string().min(1).max(120)
        .describe("A Curtsy brand route (brands[].route of get_curtsy_brands, e.g. free-people), a brand name (Free People) or a brand link (https://curtsyapp.com/b/<route>)."),
      category: z.string().min(1).max(200).optional()
        .describe("Restrict to a category: its route (categories[].route of get_curtsy_categories), e.g. /jeans-and-denim or /footwear/boots."),
      page,
      sort,
      ...filters,
    },
    post("brand"),
  );

  server.tool(
    "get_curtsy_category",
    `One Curtsy category's listings by route, path or category link, with sort, page and filters. ${FILTERS}. Returns country, currency, category {name, path, route}, subcategories [{name, route}], size_filter (the size filter this category takes), sort, filters, ${LIST}. An unknown path is a charged 404. ${NOT_SOLD} ${PRIVACY} ${ONE} ${SLOW}`,
    {
      category: z.string().min(1).max(200)
        .describe("A Curtsy category route (categories[].route of get_curtsy_categories), e.g. /footwear or /activewear/activewear-tops/sports-bras, its path (\"activewear > activewear tops > sports bras\") or a category link."),
      page,
      sort,
      ...filters,
    },
    post("category"),
  );

  server.tool(
    "get_curtsy_collection",
    `One of Curtsy's editorial collections by id and slug (or link), with sort and page: country, currency, collection {id, slug, name, description, curated_by_curtsy, url}, sort, ${LIST}. An unknown collection is a charged 404. ${PRIVACY} ${ONE} ${SLOW}`,
    {
      id: z.string().min(1).max(20).optional().describe("A Curtsy collection id (10 letters and digits), e.g. NJWfxwpxrH. Send it with slug, or send url."),
      slug: z.string().min(1).max(120).optional().describe("The collection's slug, as in its link, e.g. hiking-layers."),
      url: z.string().min(1).max(400).optional().describe("A Curtsy collection link (https://curtsyapp.com/collection/<slug>/<id>), instead of id and slug."),
      page,
      sort,
    },
    post("collection"),
  );

  server.tool(
    "get_curtsy_closet",
    `One seller's closet by seller id: country, currency, seller_id, ${SELLER_STATS}, page, page_size (50), count, has_more (true until the closet's own listing count is reached), items [{${ROW}}] (listings for sale; brand is often null here, the title usually names it), notes. A closet that is private or gone is a charged 404. ${PRIVACY} ${ONE} ${SLOW}`,
    {
      seller_id: sellerId,
      page: z.number().int().min(1).max(50).optional().describe("Page of the closet (1-50), 50 listings each."),
    },
    post("closet"),
  );

  server.tool(
    "get_curtsy_seller_reviews",
    `All the reviews Curtsy shows for one seller, in one answer (no paging): country, currency, seller_id, ${SELLER_STATS}, review_count (Curtsy's own count), count, private_dropped (reviews Curtsy marks private, not returned), reviews [{position, id, rating (5 = positive), rating_label, text, date, created_at, shipped_label, compliments, problems, reasons, automated, automated_text, item_image, withheld}], notes. The reviewer is never returned. An unknown seller is a charged 404. ${PRIVACY} ${ONE} ${SLOW}`,
    { seller_id: sellerId },
    post("seller-reviews"),
  );

  server.tool(
    "get_curtsy_brands",
    `Curtsy's brand directory (about 5,000 brands), optionally one letter: country, letter, total_brands, count, brands [{position, letter, id (the brand_id filter of search_curtsy), name, route (the input of get_curtsy_brand), url}], notes. ${ONE} ${SLOW}`,
    {
      letter: z.string().min(1).max(1).optional().describe("Only brands under this letter (a-z, or # for digits and symbols). Without it: all of them."),
    },
    post("brands"),
  );

  server.tool(
    "get_curtsy_categories",
    `Curtsy's category tree, 3 levels: country, top_level, count, categories [{name, singular_name, plural_name, path (the category filter of search_curtsy), route (the input of get_curtsy_category and the category filter of get_curtsy_brand), level, children [...]}], notes. No input. ${ONE} ${SLOW}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_curtsy_suggestions",
    `The suggestions Curtsy's search box shows for the start of a search: country, query, count, suggestions [{position, type (brand, query or brand_category), text, brand_id, brand_name, category_path}], notes. ${ONE} ${SLOW}`,
    {
      query: z.string().min(1).max(80).describe("The start of a search, as typed. Example: lulu."),
    },
    post("suggestions"),
  );

  server.tool(
    "get_curtsy_trending",
    `The searches Curtsy shows as trending, in its order: country, count, searches [text], notes. No input. ${ONE} ${SLOW}`,
    {},
    post("trending"),
  );
}
