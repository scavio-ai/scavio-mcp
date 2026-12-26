import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/1688.ts (1688.com, Alibaba's China domestic wholesale marketplace, where factories
// sell in bulk in CNY). The route path stays /api/v1/1688/...; the platform key and the platform word in tool names are `alibaba1688`
// because an identifier cannot start with a digit. 1 credit on every tool, 2 for product with premium. Rules the backend enforces and zod here does
// not: product and product_reviews take exactly one of offer_id or url. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SITE =
  "1688.com (Alibaba's China domestic wholesale marketplace, where factories sell in bulk in CNY)";
const BILL =
  "1 credit (credits_used is what was charged). When 1688.com asks for a verification step, the call fails (a 502) and is not charged; try again later. Other failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_COVERED =
  "Not covered: supplier shop pages and shop product lists, review history beyond what the offer page shows, search suggestions, the category tree, and Taobao or Tmall.";
const ITEM =
  "rank, product_id (the input of get_alibaba1688_product), title, url, image, images, price_min, price_max, price_text, currency, moq (minimum order quantity), unit, monthly_sales_text, sales_text, repeat_rate (percent of repeat buyers, when shown), service_tags (the site's service labels, e.g. 48H发货, 一件代发, 混批), guarantees (codes such as SHIP_IN_48_HOURS, SEVEN_DAY_NO_REASON_RETURN), ships_from_city, is_new, is_ad (a sponsored placement), supplier {name (business name), membership_years, trade_assurance, badges (e.g. super_factory, powerful_merchants, tp_member)}";

const offer = {
  offer_id: z.string().min(6).max(20).optional()
    .describe("A 1688.com offer id (items[].product_id from search_alibaba1688, 6 to 15 digits), e.g. '844959449618'. Send this or url."),
  url: z.string().min(20).max(600).optional()
    .describe("Or a 1688.com offer link (https://detail.1688.com/offer/<id>.html), instead of offer_id."),
};

const premium = z.boolean().optional()
  .describe("true fetches the offer with higher reliability for 2 credits instead of 1. Off by default; use it to resend a request that failed with a 502.");

export function registerAlibaba1688Tools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/1688/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_alibaba1688",
    `Search ${SITE} by keyword, 60 offers a page, with sort and the site's own filters (unit price range, minimum order quantity, supplier province / city). language zh (default) is the domestic site in CNY; zh-tw stays in CNY; en, ru, th, pt, es, tr, ja, ko, vi, km and id are the site's overseas views, with machine-translated titles and prices converted to USD. Returns query, language, currency (says which), page, page_size, sort, filters (as the site applied them), total (1688.com counts up to 2000), total_pages, has_more, count, ad_count, items [{${ITEM}}]. A filter value the site does not take is a 400 (not charged). Usually 3-10 s; allow a client timeout of at least 120 s. ${NOT_COVERED} ${BILL}`,
    {
      query: z.string().min(1).max(100)
        .describe("Search keyword, e.g. '保温杯' or, with an overseas language view, 'thermos cup'. Chinese keywords match the domestic catalogue best."),
      language: z.enum(["zh", "zh-tw", "en", "ru", "th", "pt", "es", "tr", "ja", "ko", "vi", "km", "id"]).optional()
        .describe("Language view: zh (default, CNY), zh-tw (Traditional Chinese, CNY), or an overseas view (USD)."),
      page: z.number().int().min(1).max(34).optional().describe("Results page, 1-34 (60 offers a page; 1688.com lists up to 2000 offers per search)."),
      sort: z.enum(["relevance", "sales", "sales_90_days", "price_asc", "price_desc"]).optional()
        .describe("relevance (default), sales (most sold), sales_90_days (most sold in the last 90 days), price_asc or price_desc."),
      price_min: z.number().min(0).optional().describe("Lowest unit price, in the answer's currency."),
      price_max: z.number().min(0).optional().describe("Highest unit price, in the answer's currency."),
      moq_min: z.number().int().min(1).optional()
        .describe("Keeps offers whose minimum order quantity is at least this many units (the site's minimum-order filter)."),
      province: z.string().min(1).max(20).optional().describe("Supplier province as 1688.com writes it, in Chinese, e.g. '浙江' or '广东'."),
      city: z.string().min(1).max(20).optional().describe("Supplier city as 1688.com writes it, in Chinese with its 市 suffix, e.g. '义乌市' or '深圳市'."),
    },
    post("search"),
  );

  server.tool(
    "get_alibaba1688_product",
    `One offer of ${SITE} by offer id or link, in Chinese with prices in CNY: offer_id, url, title, category_id, currency, unit, price_visible, price_hidden_reason (private_price when the supplier shows prices to approved buyers only; every price is then null), price_type (quantity_breaks or per_sku), price_min, price_max, price_breaks [{min_quantity, max_quantity, price}] (the unit price per order-quantity band), moq, total_stock, sold {text, period, count}, rating {good_rate, goods_grade, tags [{name, count}], impressions [{name, count}]}, sku_dimensions [{name, values [{name, image}]}], sku_count, skus [{sku_id, spec [{name, value}], spec_text, price, discount_price (null where the offer prices by quantity breaks), stock, sold}], specs [{name, value}], pack {unit_weight_kg, per_sku [{sku_id, spec_values, weight_g, length_cm, width_cm, height_cm, volume_cm3}]}, shipping {ships_from, ships_from_division_code, delivery_promise, delivery_days, free_shipping, fee_rule}, services [{name, description}], promotions, images (the main gallery), description_images (the images of the long description, 详情图, in page order, without the cards of recommended products; null when the description could not be read, empty when it has no images), video, supplier {company_name, type (factory or default), factory, service_score, repeat_rate_3m}. An offer id 1688.com does not have is a charged 404. Usually 2-10 s; allow a client timeout of at least 120 s. ${BILL} After a 502 the request can be resent with premium: true, which is more reliable and costs 2 credits.`,
    { ...offer, premium },
    post("product"),
  );

  server.tool(
    "get_alibaba1688_product_reviews",
    `The reviews shown on one offer page of ${SITE} (usually 3 to 7: the first page only), the offer's review summary and the supplier's business card: offer_id, url, review_summary {good_rate, goods_grade, average_star, review_count_text, tags [{name, count}], impressions [{name, count}], fulfillment [{name, value}]}, count, reviews [{review_id, content, quantity, unit, spec [{name, value}], images, published_at}] (no star rating per review: use review_summary's average; no reviewer names, buyer levels or locations), supplier {company_name, business_type (e.g. 生产厂家 manufacturer, 经销批发 wholesaler), label, location, established, years_on_platform, repeat_rate, super_factory, powerful_merchant, customer_star, service_scores [{key, score}], factory {facts [{name, value}], tags}}. An offer id 1688.com does not have is a charged 404. Slower than get_alibaba1688_product: usually 12-21 s; allow a client timeout of at least 180 s. ${NOT_COVERED} ${BILL}`,
    offer,
    post("product-reviews"),
  );
}
