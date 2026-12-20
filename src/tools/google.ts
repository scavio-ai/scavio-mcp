import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

/**
 * Shopping records carry both a durable catalog_id and an
 * immersive_product_page_token (~1.4KB of base64 each, 60+ per page). The
 * token is only an alternative way into google_shopping_product, and
 * catalog_id+query is the documented full-data path, so the token is dropped
 * from records that have a catalog_id. Records without one keep their token,
 * so every result stays openable. MCP output only; the REST API is unchanged.
 */
function shoppingTokens(data: unknown): unknown {
  const strip = (list: unknown) => {
    if (!Array.isArray(list)) return list;
    return list.map((r) => {
      if (r && typeof r === "object" && "catalog_id" in r && (r as Record<string, unknown>).catalog_id) {
        const { immersive_product_page_token: _drop, ...rest } = r as Record<string, unknown>;
        return rest;
      }
      return r;
    });
  };
  if (!data || typeof data !== "object") return data;
  const d = data as Record<string, unknown>;
  const out: Record<string, unknown> = { ...d, shopping_results: strip(d.shopping_results) };
  if (Array.isArray(d.categorized_shopping_results)) {
    out.categorized_shopping_results = d.categorized_shopping_results.map((c) =>
      c && typeof c === "object" ? { ...c, shopping_results: strip((c as Record<string, unknown>).shopping_results) } : c,
    );
  }
  return out;
}

export function registerGoogleTools(server: McpServer, getClient: () => ScavioClient) {
  server.tool(
    "search_google",
    `Search Google, return SERP results with organic, ads, AI Overview. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Search query."),
      device: z.enum(["desktop", "mobile"]).optional()
        .describe("Device."),
      start: z.number().int().optional()
        .describe("Offset: 0=page 1, 10=page 2."),
      include_html: z.boolean().optional()
        .describe("Include raw HTML."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
      location: z.string().optional()
        .describe("Location name, auto-encoded to UULE, e.g. 'Austin,Texas,United States'. Localizes the local pack only; set web_only for organic results ranked for this location."),
      uule: z.string().optional()
        .describe("UULE string, overrides location."),
      lr: z.string().optional()
        .describe("e.g. 'lang_en'."),
      cr: z.string().optional()
        .describe("e.g. 'countryUS'."),
      safe: z.enum(["active"]).optional()
        .describe("SafeSearch."),
      nfpr: z.boolean().optional()
        .describe("Disable spelling correction."),
      filter: z.enum(["0", "1"]).optional()
        .describe("'0' disables omitted-results filter."),
      time_period: z.enum(["last_hour", "last_day", "last_week", "last_month", "last_year"]).optional()
        .describe("Time window."),
      resolve_ai_overview: z.boolean().optional()
        .describe("Resolve deferred AI Overview (default true)."),
      web_only: z.boolean().optional()
        .describe("Google's Web results only: organic_results ranked for location (local rank tracking). No local pack, ads, PAA or AI Overview; call again without it for local_results."),
      resolve_goto: z.boolean().optional()
        .describe("Replace organic google.com/goto redirects with real page URLs (original in goto_link). Slow: waits ~2 min, max ~4. +1 credit per link resolved. Use only when exact URLs are needed; site_url already gives each result's site."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_custom_search",
    `Google search in the Custom Search JSON API (CSE) format: items[] with title/link/snippet/displayLink, searchInformation, queries.nextPage. Use when porting CSE code or when items[] is wanted; search_google returns the richer full SERP. 1 credit.`,
    {
      q: z.string().min(1).max(500)
        .describe("Search query."),
      num: z.number().int().min(1).max(10).optional()
        .describe("Results, 1-10 (default 10)."),
      start: z.number().int().min(1).max(100).optional()
        .describe("1-based first result. start+num <= 100."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      lr: z.string().optional()
        .describe("e.g. 'lang_en'."),
      cr: z.string().optional()
        .describe("e.g. 'countryUS'."),
      safe: z.enum(["active", "off"]).optional()
        .describe("SafeSearch."),
      date_restrict: z.string().optional()
        .describe("d[N]/w[N]/m[N]/y[N], e.g. 'm6'."),
      site_search: z.string().optional()
        .describe("Site to include/exclude, e.g. 'example.com'. Enforced on results."),
      site_search_filter: z.enum(["i", "e"]).optional()
        .describe("'i' include (default), 'e' exclude."),
      exact_terms: z.string().optional()
        .describe("Phrase every result must contain."),
      exclude_terms: z.string().optional()
        .describe("Word or phrase to exclude."),
      or_terms: z.string().optional()
        .describe("Space-separated; each result has at least one."),
      file_type: z.string().optional()
        .describe("Extension, e.g. 'pdf'."),
      resolve_goto: z.boolean().optional()
        .describe("Replace google.com/goto redirects in items[].link with real page URLs. Slow: waits ~2 min, max ~4. +1 credit per link resolved. Use only when exact URLs are needed; displayLink already gives each result's site."),
    },
    async (params) => {
      const wire: Record<string, unknown> = {
        q: params.q,
        num: params.num,
        start: params.start,
        gl: params.gl,
        hl: params.hl,
        lr: params.lr,
        cr: params.cr,
        safe: params.safe,
        dateRestrict: params.date_restrict,
        siteSearch: params.site_search,
        siteSearchFilter: params.site_search_filter,
        exactTerms: params.exact_terms,
        excludeTerms: params.exclude_terms,
        orTerms: params.or_terms,
        fileType: params.file_type,
        resolve_goto: params.resolve_goto,
      };
      for (const k of Object.keys(wire)) if (wire[k] === undefined) delete wire[k];
      try {
        const data = await getClient().post("/api/v1/google/customsearch", wire);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_ai_mode",
    `Google AI Mode: synthesized answer with cited sources. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Question or prompt."),
      device: z.enum(["desktop", "mobile"]).optional()
        .describe("Device."),
      include_html: z.boolean().optional()
        .describe("Include raw HTML."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
      location: z.string().optional()
        .describe("Location name, auto-encoded to UULE."),
      uule: z.string().optional()
        .describe("UULE string, overrides location."),
      safe: z.enum(["active"]).optional()
        .describe("SafeSearch."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/ai-mode", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_maps_search",
    `Search Google Maps for local businesses and places. Each result carries a place_id: pass it to company_enrich for the business's emails, phones, socials and owner. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Search query."),
      start: z.number().int().optional()
        .describe("Offset, multiples of 20."),
      ll: z.string().optional()
        .describe("Map center '@lat,lng,zoomz'."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/maps/search", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_maps_place",
    `Google Maps place details. Provide place_id or data_cid. 1 credit.`,
    {
      place_id: z.string().optional()
        .describe("Place ID (ChIJ...)."),
      data_cid: z.string().optional()
        .describe("Numeric CID."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/maps/place", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_maps_reviews",
    `Google Maps reviews for a place. Provide data_id or place_id. Paginate with next_page_token. 1 credit.`,
    {
      data_id: z.string().optional()
        .describe("Data ID (0xHEX:0xHEX)."),
      place_id: z.string().optional()
        .describe("Place ID (ChIJ...)."),
      num: z.number().int().optional()
        .describe("Reviews per page, 1-20."),
      next_page_token: z.string().optional()
        .describe("Pagination cursor."),
      sort_by: z.enum(["relevance", "newest", "highest_rating", "lowest_rating"]).optional()
        .describe("Sort order."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/maps/reviews", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_shopping",
    `Search Google Shopping for products with prices across retailers. Returns the top 10 shopping_results by default (limit to change). Pass catalog_id+query to google_shopping_product for detail. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Product query."),
      device: z.enum(["desktop", "mobile"]).optional()
        .describe("Device."),
      start: z.number().int().optional()
        .describe("Result offset."),
      min_price: z.number().int().optional()
        .describe("Min price."),
      max_price: z.number().int().optional()
        .describe("Max price."),
      sort_by: z.number().int().optional()
        .describe("0=relevance, 1=price asc, 2=price desc."),
      free_shipping: z.boolean().optional()
        .describe("Free shipping only."),
      on_sale: z.boolean().optional()
        .describe("On sale only."),
      shoprs: z.string().optional()
        .describe("Shopping filter token."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
      location: z.string().optional()
        .describe("Location name, auto-encoded to UULE."),
      uule: z.string().optional()
        .describe("UULE string, overrides location."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("Max shopping_results returned (default 10). Local trim, same cost."),
    },
    async ({ limit, ...params }) => {
      try {
        const data = await getClient().post("/api/v2/google/shopping", params);
        return trimResponse(shoppingTokens(data), { limit: limit ?? 10, listKeys: ["shopping_results"] });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_shopping_product",
    `Google Shopping product detail and sellers. Pass catalog_id+query for full data. 1 credit.`,
    {
      catalog_id: z.string().optional()
        .describe("Product catalog id."),
      query: z.string().optional()
        .describe("Required with catalog_id."),
      immersive_product_page_token: z.string().optional()
        .describe("Product page token."),
      page_token: z.string().optional()
        .describe("Alias for immersive_product_page_token."),
      product_id: z.string().optional()
        .describe("Product id."),
      device: z.enum(["desktop", "mobile", "tablet"]).optional()
        .describe("Device."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
      sort_by: z.enum(["base_price", "total_price", "promotion", "seller_rating"]).optional()
        .describe("Seller sort."),
      load_all_stores: z.boolean().optional()
        .describe("Load all stores."),
      more_stores: z.boolean().optional()
        .describe("Fetch more stores."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      location: z.string().optional()
        .describe("Location name, auto-encoded to UULE."),
      uule: z.string().optional()
        .describe("UULE string, overrides location."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/shopping/product", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_shopping_stores",
    `Paginate google_shopping_product sellers. 1 credit.`,
    {
      catalog_id: z.string()
        .describe("Product catalog id."),
      next_page_token: z.string()
        .describe("Cursor from google_shopping_product."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/shopping/product/stores", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_flights",
    `Search Google Flights. Requires departure_id, arrival_id, outbound_date; set return_date for round trip (type=1). 1 credit.`,
    {
      departure_id: z.string()
        .describe("IATA code(s), comma-separated."),
      arrival_id: z.string()
        .describe("IATA code(s), comma-separated."),
      outbound_date: z.string()
        .describe("YYYY-MM-DD."),
      type: z.number().int().optional()
        .describe("1=round trip, 2=one way, 3=multi-city."),
      return_date: z.string().optional()
        .describe("YYYY-MM-DD; required when type=1."),
      adults: z.number().int().optional()
        .describe("Adults, 1-9."),
      children: z.number().int().optional()
        .describe("Children, 0-9."),
      infants_in_seat: z.number().int().optional()
        .describe("0-4."),
      infants_on_lap: z.number().int().optional()
        .describe("0-4."),
      travel_class: z.number().int().optional()
        .describe("1=economy, 2=premium, 3=business, 4=first."),
      stops: z.number().int().optional()
        .describe("0=any, 1=nonstop, 2=1 stop, 3=2 stops."),
      sort_by: z.number().int().optional()
        .describe("1=top, 2=price, 3=departure, 4=arrival, 5=duration, 6=emissions."),
      include_airlines: z.string().optional()
        .describe("Airline codes to include, comma-separated."),
      exclude_airlines: z.string().optional()
        .describe("Airline codes to exclude, comma-separated."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      currency: z.string().optional()
        .describe("e.g. 'USD'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/flights", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_hotels",
    `Search Google Hotels. Pass detail_token from results to google_hotels_detail. 1 credit.`,
    {
      query: z.string()
        .describe("e.g. 'Austin hotels'."),
      check_in_date: z.string()
        .describe("YYYY-MM-DD."),
      check_out_date: z.string()
        .describe("YYYY-MM-DD."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      currency: z.string().optional()
        .describe("e.g. 'USD'."),
      sort_by: z.number().int().optional()
        .describe("3=lowest price, 8=highest rating, 13=most reviewed."),
      min_price: z.number().int().optional()
        .describe("Min nightly price."),
      max_price: z.number().int().optional()
        .describe("Max nightly price."),
      rating: z.number().int().optional()
        .describe("7=3.5+, 8=4.0+, 9=4.5+."),
      hotel_class: z.string().optional()
        .describe("Star ratings, e.g. '4,5'."),
      amenities: z.string().optional()
        .describe("Amenity ids, comma-separated."),
      property_types: z.string().optional()
        .describe("Property-type ids, e.g. '12'."),
      free_cancellation: z.boolean().optional()
        .describe("Free cancellation only."),
      eco_certified: z.boolean().optional()
        .describe("Eco-certified only."),
      special_offers: z.boolean().optional()
        .describe("Special offers only."),
      next_page_token: z.string().optional()
        .describe("Pagination cursor."),
      limit: z.number().int().optional()
        .describe("Results to return, 1-20."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/hotels", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_hotels_detail",
    `Booking-site prices for one Google Hotels property from a detail_token: property.booking_sources[] (name, rate_per_night, total_rate). Details like rating and amenities come from google_hotels. 1 credit.`,
    {
      detail_token: z.string()
        .describe("From google_hotels results."),
      check_in_date: z.string()
        .describe("YYYY-MM-DD."),
      check_out_date: z.string()
        .describe("YYYY-MM-DD."),
      currency: z.string().optional()
        .describe("e.g. 'USD'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/hotels/detail", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_news",
    `Google News results. Query or browse via topic/story/publication token. Returns the first 20 news_results by default (limit to change). 1 credit.`,
    {
      query: z.string().optional()
        .describe("Keyword search."),
      topic_token: z.string().optional()
        .describe("Topic token."),
      section_token: z.string().optional()
        .describe("Section token."),
      story_token: z.string().optional()
        .describe("Story token."),
      publication_token: z.string().optional()
        .describe("Publication token."),
      kgmid: z.string().optional()
        .describe("Knowledge Graph entity id."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      gl: z.string().optional()
        .describe("Country, e.g. 'us'."),
      google_domain: z.string().optional()
        .describe("e.g. 'google.co.uk'."),
      so: z.number().int().optional()
        .describe("0=relevance, 1=date."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("Max news_results returned (default 20). Local trim, same cost."),
    },
    async ({ limit, ...params }) => {
      try {
        const data = await getClient().post("/api/v2/google/news", params);
        return trimResponse(data, { limit: limit ?? 20, listKeys: ["news_results"], dropKeys: ["thumbnail_small", "icon"] });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_trends",
    `Google Trends interest data. Comma-separate up to 5 terms to compare on one 0-100 scale. 1 credit for one term, 3 credits for a comparison.`,
    {
      query: z.string()
        .describe("Term(s), comma-separated to compare (max 5)."),
      geo: z.string().optional()
        .describe("e.g. 'US', 'US-CA'."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      date: z.string().optional()
        .describe("e.g. 'today 12-m', 'now 7-d'."),
      tz: z.string().optional()
        .describe("Timezone offset in minutes."),
      data_type: z.enum(["TIMESERIES", "GEO_MAP", "GEO_MAP_0", "RELATED_QUERIES", "RELATED_TOPICS"]).optional()
        .describe("Dataset to return. GEO_MAP_0, RELATED_QUERIES, RELATED_TOPICS accept a single term only."),
      cat: z.string().optional()
        .describe("Category id."),
      gprop: z.enum(["images", "news", "youtube", "froogle"]).optional()
        .describe("Property filter."),
      region: z.enum(["COUNTRY", "REGION", "DMA", "CITY"]).optional()
        .describe("GEO_MAP resolution."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v2/google/trends", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_trending",
    `Google Trending Now searches for a country. Returns the first 50 trends by default (limit to change; a day can have 400+). 1 credit.`,
    {
      geo: z.string()
        .describe("e.g. 'US'."),
      hl: z.string().optional()
        .describe("Language, e.g. 'en'."),
      hours: z.number().int().optional()
        .describe("Window: 4, 24, 48, or 168."),
      cat: z.number().int().optional()
        .describe("Category, 0-20."),
      sort: z.enum(["relevance", "search_volume", "recency", "title"]).optional()
        .describe("Sort."),
      status: z.enum(["all", "active"]).optional()
        .describe("Trend status filter."),
      limit: z.number().int().min(1).max(500).optional()
        .describe("Max trends returned (default 50). Local trim, same cost."),
    },
    async ({ limit, ...params }) => {
      try {
        const data = await getClient().post("/api/v2/google/trending", params);
        return trimResponse(data, { limit: limit ?? 50, listKeys: ["trends"] });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "google_maps_geo_grid",
    "Track where a business ranks in Google Maps local results across a grid of points around a location \u2014 the classic local-SEO geo-grid. Given a search term and a target business (by Place ID and/or name), returns the business's rank at each grid point plus an aggregate summary (average, best, worst rank and coverage). Billed per grid point: N x N points cost N^2 credits, and any point that returns no data is not charged.",
    {
      query: z.string().min(1).max(500)
        .describe("The search term to measure the business's local ranking for"),
      target_place_id: z.string().min(1).max(256).optional()
        .describe("Place ID of the business to track (exact match, preferred). Provide this and/or target_name."),
      target_name: z.string().min(1).max(256).optional()
        .describe("Business name to track (case-insensitive substring match). Used when no target_place_id is given."),
      center: z.object({ lat: z.number().min(-90).max(90).describe("Center latitude"), lng: z.number().min(-180).max(180).describe("Center longitude") })
        .describe("Geographic center of the grid"),
      grid_size: z.number().int().optional()
        .describe("Grid dimension N for an N x N lattice of points (3, 5, or 7)"),
      radius_km: z.number().max(100).optional()
        .describe("Half-extent of the grid from the center, in kilometers"),
      zoom: z.number().int().min(1).max(21).optional()
        .describe("Map zoom level applied at every grid point"),
      hl: z.string().min(2).max(5).optional()
        .describe("UI language"),
      gl: z.string().min(2).max(2).optional()
        .describe("Geo location country"),
      google_domain: z.string().min(1).max(64).optional()
        .describe("Regional Google domain"),
    },
    async (params) => {
      try {
        return trimResponse(await getClient().post("/api/v2/google/maps/geo-grid", params));
      } catch (err) {
        return handleApiError(err);
      }
    },
  );
}
