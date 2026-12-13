import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/verizon.ts: Verizon's own US online device shop (phones, smartwatches, tablets,
// hotspots and accessories), www.verizon.com, USD only; no country or language field. Two tools, 1 credit each; no
// keyword search. category: 24 products a page (VZ_PAGE_SIZE), page 1 to 100 (VZ_MAX_PAGE), one optional brand
// (facets.brands[].value); no sort, no other filter. Rules the backend enforces and zod here does not: category aliases
// (phones, smartwatches, hotspots, certified-pre-owned, accessories = products/allproducts; any other single name is an
// accessory category under products/); a category link carries its own brand and page, and a brand sent both in the
// link and as brand is a 400; product takes url or slug (url wins), the slug <category>/<product>. An unknown category
// or brand, a page past the last or an unknown product is a charged 404. One backend time constant: TIME. No zod
// `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "Verizon's own online device shop (phones, smartwatches, tablets, hotspots and accessories)";
const MARKET = "Verizon's online shop in the United States (www.verizon.com), prices in USD; no other country.";
const PRICES =
  "Prices are as shown by Verizon, before tax: full_retail_price is the full retail price (original_price, and discounted_price where Verizon shows one, else null); the monthly device-payment price is Verizon's price per month for the term shown, with its down payment. A monthly price or an offer monthly price is a payment for the term, not the device's price. Promotions are Verizon's own offer lines as written, with the buying paths they apply to (new_customer, add_a_line, upgrade); their line, plan and trade-in conditions are Verizon's. Savings are never computed and no plan price is included in a device price.";
const ITEM =
  "{name, brand, product_id, slug, url, product_type, default_sku_id, default_model, storage, colors [{name, out_of_stock}], certified_pre_owned, all_out_of_stock, rating, review_count, full_retail_price {original_price, discounted_price}, monthly_price {price, discounted_price, term_months, down_payment}, promotions [{text, type, for}], release_date}";
const SKU =
  "{sku_id, model, name, color, capacity, condition, upc, in_stock, units_available, backorder, preorder, ship_date, coming_soon, store_pickup_eligible, full_retail_price {original_price, discounted_price}, device_payment [{term_months, monthly_price, down_payment, offer_monthly_price, offer, offer_for, terms_text}], default_term_months}";
const TIME = "Usually 3 to 25 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Verizon.";

export function registerVerizonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/verizon/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_verizon_category",
    `One page of a category of ${SITE} by its name or link: smartphones, basic-phones, connected-smartwatches, tablets, internet-devices (hotspots), certified-pre-owned, accessories (every accessory) or an accessory category such as phone-cases, audio, chargers or screen-protectors, optionally for one brand. 24 products a page in the shop's own featured order, with Verizon's total, page count and the brands with their counts. Each product with its name, brand, product id, link, default SKU, storage, colors (with the shop's out-of-stock flag), rating, review count, full retail price, monthly device-payment price with its term and down payment (devices; accessories show none), Verizon's promotion lines with the buying paths they apply to, and release date. There is no keyword search, no sort and no filter other than brand: start from a category. ${MARKET} Returns store, country, currency, site, category, brand, name, url, page, pages, per_page, total, count, has_next_page, items [${ITEM}], facets {brands [{name, value, count}]}, notes. A category with no products answers total 0 with no items. Send items[].slug to get_verizon_product for every SKU with its UPC, stock, units available, each payment term with Verizon's own disclosure, the promotions' line and plan conditions, specs and box contents. An unknown category or brand, or a page past the last, is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(600)
        .describe("A category as the shop's links name it: smartphones, basic-phones, connected-smartwatches, tablets, internet-devices, certified-pre-owned (smartphones/certified-pre-owned), accessories (products/allproducts) or an accessory category such as phone-cases, audio, chargers or screen-protectors (products/phone-cases ...); or a Verizon category link such as https://www.verizon.com/smartphones/apple/ (its brand and page are read from the link)."),
      brand: z.string().min(1).max(60).optional()
        .describe("One brand as facets.brands[].value gives it, e.g. apple, samsung, google, motorola or otterbox. Leave it out for every brand. Not with a category link that already carries a brand."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page number, 1 (default) to 100; 24 products a page."),
    },
    post("category"),
  );

  server.tool(
    "get_verizon_product",
    `One device or accessory of ${SITE} by its link or slug: name, brand, category, operating system, certified pre-owned, coming soon and out-of-stock flags, rating, review count, release date, conditions, Verizon's promotions (text, type: trade_in, bill_credit, deal, buy_more_save_more or featured; the buying paths they apply to: new_customer, add_a_line, upgrade; the line and plan requirement as written), and every SKU (color, capacity, condition) with its UPC, full retail price, monthly device-payment price per term (12 / 24 / 36 / 48 months as shown) with the down payment, the offer monthly price with the offer it needs and its buying paths, and Verizon's own payment disclosure as written (terms_text), the shop's in-stock flag, units available (only where the SKU shows in stock, else null), back-order and pre-order flags, ship date and store-pickup flag; box contents, specs and the category path. ${MARKET} Returns store, country, currency, site, product_id, name, display_name, brand, category, slug, url, operating_system, certified_pre_owned, coming_soon, out_of_stock, rating, review_count, release_date, default_sku_id, conditions [{name, description}], promotions [{text, type, for, line_requirement, plan_requirement}], skus [${SKU}], in_the_box, specs, breadcrumb [{name, url}], notes. promotions are the offers shown for the default SKU (default_sku_id); each SKU's own term offer is in its device_payment. ${PRICES} Review texts and images are not returned. An unknown product is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(20).max(1000).optional()
        .describe("A Verizon product link as items[].url gives it, e.g. https://www.verizon.com/smartphones/samsung-galaxy-z-fold8/. Send url or slug."),
      slug: z.string().min(3).max(300).optional()
        .describe("A Verizon product as items[].slug gives it: its category and name, e.g. smartphones/samsung-galaxy-z-fold8, tablets/apple-ipad-a16 or products/apple-airpods-5. Send url or slug."),
    },
    post("product"),
  );
}
