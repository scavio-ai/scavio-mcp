import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/tradera.ts: Tradera (tradera.com), Sweden's online marketplace for auctions,
// fixed-price and second-hand items. One market, Sweden in SEK, Swedish values as Tradera gives them; `language` sv
// (default) or en (Tradera's English site: translated titles, the same SEK prices) on every tool. Three tools, 1 credit
// each. Rules the backend enforces and zod here does not: search needs query, category_id or both; query needs a letter
// or digit; min_price not above max_price; a page above 125 is a refused 400 naming the cap; item takes exactly one of id
// or url (an item link on tradera.com; an /en/ link defaults to language en). An item Tradera does not have is a
// charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SITE = "Tradera (tradera.com), Sweden's online marketplace for auctions, fixed-price and second-hand items";
const MARKET =
  "Sweden only: prices in SEK, Swedish values (titles, categories, conditions, attributes) as Tradera gives them; language en returns Tradera's English site (Tradera's own translated titles, the same SEK prices).";
const PRICES =
  "Prices are as shown on Tradera, in SEK; savings are never computed. discount_rate and price_before_discount are set only where the page shows a discount, else null. Sold prices and ended listings are as shown by Tradera.";
const PRIVACY =
  "Privacy: bidder and buyer data is never returned (no bidder, buyer or winner field; bid counts and amounts only, as shown); private sellers' names are never returned. A private seller is a Tradera member id, seller type, the town the page shows and the rating average and count; a company seller adds its business name, has_shop and its Tradera shop link. Phone numbers, email addresses and IBANs written into titles and descriptions are replaced with [phone removed] / [email removed] / [iban removed].";
const TIME = "Usually 1 to 6 s; allow 60 s.";
const SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Tradera.";
const ROW =
  "id, url, title, category_id, images, item_type, active, end_time, price, bid_count, buy_now_price, discount_rate, price_before_discount, sold_price, seller {type, name}";

const ITEM_TYPES = ["all", "auction", "fixed_price", "contact_only"] as const;
const SELLER_TYPES = ["all", "private", "company"] as const;
const STATUSES = ["active", "sold", "unsold"] as const;
const SORTS = [
  "relevance", "ending_soon", "newest", "price_desc", "price_asc", "price_with_shipping_desc", "price_with_shipping_asc",
  "most_bids", "fewest_bids", "popular",
] as const;
const COUNTIES = [
  "blekinge", "dalarna", "gavleborg", "gotland", "halland", "jamtland", "jonkoping", "kalmar", "kronoberg", "norrbotten",
  "skane", "sodermanland", "stockholm", "uppsala", "varmland", "vasterbotten", "vasternorrland", "vastmanland",
  "vastra_gotaland", "orebro", "ostergotland",
] as const;
const CONDITIONS = ["unused", "very_good", "good", "okay", "defective"] as const;

const language = () =>
  z.enum(["sv", "en"]).optional()
    .describe("sv (default, Tradera's Swedish site) or en (Tradera's English site: Tradera's own translated titles, the same SEK prices).");
const numericId = (digits: number) =>
  z.union([z.number().int().positive().max(10 ** digits - 1), z.string().regex(new RegExp(`^\\d{1,${digits}}$`))]);

export function registerTraderaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/tradera/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_tradera",
    `Items on ${SITE}, for the words typed and the category chosen, with Tradera's filters (auction, fixed-price or contact-only items; private or company sellers; active, sold or unsold listings; the pickup county; condition; a price range in SEK) and its 10 sorts (relevance, ending soon, newest, price, price with shipping, most or fewest bids, popular): 80 items a page, pages 1 to 125 (Tradera shows at most 125 pages per search), with the result count the page shows and the filter counts (categories, seller types, conditions). ${MARKET} Returns site, country, language, currency, query, category_id, item_type, seller_type, status, county, condition, min_price, max_price, sort, page, total, total_capped, has_more, url, count, items [{${ROW}}], facets {category_path, categories [{id, name, count, url}], seller_types {all, private, company}, conditions [{condition, value, name, count}]}, notes. items come in the order Tradera shows them. price is the current price on the card: the leading bid on an auction with bids, the opening bid on an auction without bids, the fixed price on fixed-price, shop and contact-only items; buy_now_price is the Köp nu (buy now) price where the item offers one. item_type is Tradera's own: Auction, AuctionBin (auction with a buy now price), PureBin (fixed price), ShopItem (a company shop item, no end_time) or ContactOnly. With status sold or unsold the items are ended listings as shown by Tradera; sold_price is set where Tradera shows the price an item sold for (null on active and unsold items). total is the count the page shows: above 500 results a search page shows 500+ (total 500, total_capped true); a category search shows the exact count. Result rows carry no seller id: seller.type is company on shop items and follows seller_type when one is sent, else null; seller.name is the business name on company rows only. Send items[].id to get_tradera_item for the bids, shipping, description and seller. ${PRICES} ${PRIVACY} A page above 125 is a refused 400: narrow the search (category, filters, price) to reach more items. Not offered: bid history, member or shop item lists, search suggestions, saved searches, messages, other countries. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100).optional()
        .describe("Words typed into Tradera's search box, e.g. lego star wars or klocka. Send query, category_id or both."),
      category_id: numericId(8).optional()
        .describe("A category id as get_tradera_categories (categories[].id or children[].id) or facets.categories list it, e.g. 302571 (Leksaker), 1804 (LEGO) or 340186 (iPhone iOS). Default: all categories."),
      item_type: z.enum(ITEM_TYPES).optional()
        .describe("all (default), auction (with or without a buy now price), fixed_price or contact_only."),
      seller_type: z.enum(SELLER_TYPES).optional()
        .describe("all (default), private or company (Tradera's own seller filter)."),
      status: z.enum(STATUSES).optional()
        .describe("active (default), sold or unsold: sold and unsold are ended listings as shown by Tradera."),
      county: z.enum(COUNTIES).optional()
        .describe(`Tradera's pickup (Avhämtning) filter, one of the 21 Swedish counties: ${COUNTIES.join(", ")}. Default: all of Sweden.`),
      condition: z.enum(CONDITIONS).optional()
        .describe("unused (Oanvänt), very_good (Mycket gott skick), good (Gott använt skick), okay (Okej använt skick) or defective (Defekt). Default: every condition."),
      min_price: z.number().int().min(0).max(100000000).optional().describe("Lowest price in whole SEK."),
      max_price: z.number().int().min(0).max(100000000).optional().describe("Highest price in whole SEK."),
      sort: z.enum(SORTS).optional()
        .describe("relevance (default, Tradera's own order), ending_soon, newest, price_desc, price_asc, price_with_shipping_desc, price_with_shipping_asc, most_bids, fewest_bids or popular (Tradera's Popularitet order)."),
      language: language(),
      page: z.number().int().min(1).max(125).optional()
        .describe("Page, 1-125, 80 items a page (default 1). Tradera shows at most 125 pages per search."),
    },
    post("search"),
  );

  server.tool(
    "get_tradera_item",
    `One listing on ${SITE} by its id or link: title, item type, the category path with ids, condition and every attribute, quantity, start and end time, seconds left, visits as shown, opening bid, leading bid, next valid bid, bid count, whether the reserve price is reached, buy now price, discount as shown, the active, ended and sold state with the sold price as shown by Tradera, images, shipping options with their SEK costs, payment options, the buyer protection fee as shown, the description and the seller. ${MARKET} Returns site, country, language, currency, requested, id, url, title, original_language, item_type, category {id, name, path [{id, name, count, url}]}, condition {value, name, description}, attributes [{field, name, values}], quantity, start_time, end_time, seconds_left, visits, active, ended, finalized, sold, sold_price, sold_via, opening_bid, buy_now_price, discount_rate, price_before_discount, bid_count, leading_bid, next_valid_bid, reserve_price_reached, make_an_offer, current_price, availability, images, shipping [{provider, cost, from_country, to_country, pickup}], payment_options, buyer_protection {available, mandatory, fee_for_buy_now, total_for_buy_now, availability}, description, seller {member_id, type, name, has_shop, shop_url, city, country, verified, rating_average, rating_count}, notes. opening_bid, leading_bid (null while there are no bids) and next_valid_bid are set on auctions; buy_now_price is the Köp nu (buy now) or fixed price; current_price and availability are what the page states for the item. sold is Tradera's own sold flag; sold_price and sold_via (Auction, or Bin for buy now) are set on sold items as shown by Tradera, null on all others. Shop items (item_type ShopItem) stay listed while in stock and carry no end time. pickup true on a shipping option means collect from the seller. seller.name, has_shop and shop_url are set for company sellers only. ${PRICES} ${PRIVACY} An item Tradera does not have is a charged 404. Not offered: bid history, the seller's other items. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.union([z.string().min(5).max(14), z.number().int().positive()]).optional()
        .describe("items[].id of search_tradera: the item number in a Tradera link, e.g. 766244105. Send id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or an item link on tradera.com (items[].url of search_tradera), e.g. https://www.tradera.com/item/180405/766244105/lego-6285-black-seas-barracuda. An /en/ link answers in English unless language says otherwise."),
      language: language(),
    },
    post("item"),
  );

  server.tool(
    "get_tradera_categories",
    `The category list of ${SITE}: the 34 top categories (such as Leksaker, Kläder, Fordon and Klockor) with their sub-categories, each with the id to send to search_tradera as category_id. Deeper categories and the item counts per category come with a search: send a category_id to search_tradera and read facets.categories. ${MARKET} Returns site, country, language, currency, count, total, categories [{id, name, url, children [{id, name, url}]}], notes. With language en the names are Tradera's own English names. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      language: language(),
    },
    post("categories"),
  );
}
