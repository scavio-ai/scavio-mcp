import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ilva.ts: ILVA, the Danish furniture retailer (ilva.dk in DKK, ilva.se in SEK). One
// tool, product, 1 credit. Rules the backend enforces and zod here does not: send exactly one of url or article_number;
// a url must be an ilva.dk / ilva.se /products/<handle> link (ilva.is is not supported) and, with country, the same store.
// Failed calls and refused inputs are not charged; a not-found is charged. Answers take 2 to 10 s, article-number lookups up to
// about 18 s; allow 180 s. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const ONE = "1 credit. Failed calls and refused inputs are not charged; a not-found is charged.";
const SITE = "ILVA, the Danish furniture and interior retailer (ilva.dk in Denmark, DKK; ilva.se in Sweden, SEK)";
const BOX =
  "{label (A, B, C ...), box_number, boxes_per_unit, dimensions {width, height, length, diameter}, weight, quantity}";
const RETURNS = `country, currency, handle, product_id, url, name, vendor, type, description, images, price, previous_price, available, article_number, variant_id, variant_title, variants [{variant_id, article_number, title, price, previous_price, available, url}], dimensions {width, depth, height, length, diameter, weight} (the assembled size, each {text, value} in cm or kg, or null), packaging {number_of_packages, packages [${BOX}]} (null when the page shows no package section), warnings (only when something is missing), notes`;
const NOTES =
  "packaging lists the delivery boxes of the chosen variant, one entry per box, with its size in cm and weight in kg: useful for van, trailer and transport planning, freight quotes and assembly planning. In each box length is ILVA's Dybde / Djup (the box's long side). The variant is the url's ?variant=, the article number's variant, else the first variant; variants can ship in other boxes, so send a variant's article_number or url for its boxes. Prices are ILVA's online prices in the store's currency; previous_price is ILVA's own struck-through price, else null. available is the online availability as shown; no store stock or delivery dates.";
const TIME = "Usually 2 to 10 s, an article-number lookup up to about 18 s; allow a client timeout of 180 s.";

export function registerIlvaTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ilva/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_ilva_product",
    `One product of ${SITE} by product link or article number, with the delivery boxes of the chosen variant: price, previous price, availability, every variant with its article number, images, description, the assembled dimensions and the packaging (number of packages and each box's width, height, length and weight). Returns ${RETURNS}. ${NOTES} Data comes in the store's language (Danish or Swedish). ${TIME} ${ONE}`,
    {
      url: z.string().min(16).max(600).optional()
        .describe("An ILVA product link on ilva.dk or ilva.se, e.g. 'https://ilva.dk/products/eiklund-vitrineskab-1', optionally with ?variant=<id> for one variant. The link's store picks the country. Send url or article_number, not both."),
      article_number: z.string().min(4).max(30).optional()
        .describe("Or ILVA's article number (Varenummer on ilva.dk, Artikelnummer on ilva.se) as the product page shows it, e.g. '1080583-5642948877' (that variant), or its base number '1080583' (the product's first variant)."),
      country: z.enum(["dk", "se"]).optional()
        .describe("dk (ilva.dk, DKK; default) or se (ilva.se, SEK). Needed with article_number for Sweden; with url it must match the link's store or be left out."),
    },
    post("product"),
  );
}
