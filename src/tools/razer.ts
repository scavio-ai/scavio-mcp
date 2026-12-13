import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/razer.ts: the Razer Store (www.razer.com, Razer's own online store: gaming mice,
// keyboards, headsets, laptops, chairs and accessories), the US store and seven English storefronts (RZ_COUNTRIES): us
// (USD), ca (CAD), gb (GBP), eu (EUR), au (AUD), sg (SGD), ap (Asia-Pacific, NZD), hk (HKD). One tool, product, 1 credit;
// no keyword search and no category listings. Rules the backend enforces and zod here does not: url must be a Razer Store
// product link (<category>/<product>, optionally ending in a SKU) or its path; country aliases (uk = gb, nz = ap, ca-en ...);
// storefronts in another language are a 400; a country or sku that disagrees with the link is a 400; sku must be a Razer
// SKU. An unknown product, or a sku the page does not list, is a charged 404. One backend time constant: TIME.
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "the Razer Store, Razer's own online store (gaming mice, keyboards, headsets, laptops, chairs and accessories)";
const MARKETS =
  "Storefronts: us (USD, the default), ca (CAD), gb (GBP), eu (EUR), au (AUD), sg (SGD), ap (Asia-Pacific, NZD) and hk (HKD), all in English, each with its own prices and SKUs (never a conversion). A link from one of these storefronts (e.g. /gb-en/...) sets the storefront by itself.";
const PRICES =
  "Prices are as shown on razer.com: price is the variant's price now (the sale price when the store shows one) and was_price the store's regular price shown next to a sale price (null when there is no sale); price_range is the store's own low and high price for the product. Savings are never computed.";
const VARIANT = "{sku, name, url, options, price, was_price, in_stock, stock_status, preorder_ship_date, badge, rating}";
const TIME = "Usually 2 to 10 s; allow 45 s.";
const SLOW = "Allow a client timeout of at least 45 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Razer.";

export function registerRazerTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/razer/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_razer_product",
    `One product of ${SITE} by its link: the product's code and name and, for the variant the link or sku names, its SKU, name and own link, price and regular price as shown, the store's low and high price for the product, stock status (in_stock, low_stock, out_of_stock or pre_order with the store's pre-order ship date as shown), the store's badge and offer line (the store's own text, as shown), the selected option values, category, summary, image, key features, specifications, delivery options as listed with their cost, the free-shipping flag and the average rating, plus every variant the page lists (colour, edition, configuration or bundle) with its own SKU, link, options, price, regular price, stock status and rating. Without sku the answer is the variant the link names, else the one the store opens the page with; send sku (variants[].sku) with the same url to pick another variant. ${MARKETS} Returns store, country, storefront, currency, site, requested_url, url, redirected, product_code, name, sku, variant_name, variant_url, price, was_price, price_range {low, high}, in_stock, stock_status, preorder_ship_date, badge, offer_text, selected_options, category, summary, image, key_features, specs [{group, name, value}], delivery [{name, text, cost}], free_shipping, rating, early_access, vip_only, options [{name, values}], variant_count, variants [${VARIANT}], notes. ${PRICES} early_access and vip_only are the store's own flags; prices shown to members only are never returned as a price. rating is the average only: review counts, review texts and stock units are not returned. There is no keyword search or category listing: look up a product by its link. An unknown product, or a sku the page does not list, is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(4).max(1000)
        .describe("A Razer Store product link (e.g. https://www.razer.com/gaming-mice/razer-viper-v3-pro or https://www.razer.com/gb-en/gaming-laptops/razer-blade-16), a variant's own link ending in its SKU (e.g. https://www.razer.com/gaming-mice/razer-viper-v3-pro/RZ01-05120200-R3U1), or its path (e.g. gaming-mice/razer-viper-v3-pro). variants[].url gives each variant's own link."),
      sku: z.string().min(4).max(40).optional()
        .describe("Optional: one of the variants the page lists, as variants[].sku gives it (e.g. RZ01-05120200-R3U1 for another colour, edition, configuration or bundle). Without it the answer is the variant the link names, else the one the store opens the page with. SKUs differ by storefront."),
      country: z.string().min(2).max(30).optional()
        .describe("The storefront: us (default, USD), ca (CAD), gb (GBP; uk is accepted), eu (EUR), au (AUD), sg (SGD), ap (Asia-Pacific, NZD) or hk (HKD), all in English. A storefront link (e.g. /gb-en/...) sets it by itself; leave it out then, or send the same one."),
    },
    post("product"),
  );
}
