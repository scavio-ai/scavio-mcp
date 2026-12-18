import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/similarweb.ts: Similarweb (similarweb.com), the website traffic and digital market
// intelligence platform. One tool, 2 credits a call. Global: any public domain, no country or language param. Rules the
// backend enforces and zod here does not: domain must be a public hostname (two labels or more, a letter top-level
// domain; an IP address, localhost or a bare word is a refused 400); the scheme, www., port, path and query are dropped
// and a subdomain is kept. A domain Similarweb shows no estimate for (unknown to it, or with too little traffic) is a
// charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every
// call.

const SITE = "Similarweb (similarweb.com), the website traffic and digital market intelligence platform";
const ESTIMATES =
  "Every figure is Similarweb's own estimate for the month in snapshot_month, as its free public page for the domain shows it, not a measured count of the site's traffic. Shares, rates and changes are fractions (0.25 = 25%).";
const RETURNS =
  "site, requested, domain, snapshot_month, description, icon, category {id, name, parent}, company {name, year_founded, employees_min, employees_max, annual_revenue_min, annual_revenue_max, revenue_currency, headquarters {city, state, country_code, country}, industry, main_domain}, ranks {global, country {country_code, country}, category {category}: each {rank, previous_rank, change, history [{month, rank}], neighbours [{rank, domain, icon}]}}, traffic {visits, visits_change, bounce_rate, pages_per_visit, average_visit_duration, average_visit_duration_seconds, chart_scale, history [{month, visits_change, chart_height}]}, traffic_sources [{source, name, rank, share}], top_countries {total, countries [{country_code, country, share, change}]}, demographics {age [{min_age, max_age, share}], gender {male, female}}, similar_sites [{domain, icon, category, category_rank, affinity}], search {organic_share, paid_share, keywords_total, top_keywords [{keyword, volume, cpc, estimated_value}]}, social_networks {networks_total, networks [{name, share, icon}]}, interests {websites_total, websites [{domain, icon}], topics, categories}, technologies {categories_total, technologies_total, categories [{category {id, name}, top_technology, top_technology_icon, technologies_total}]}, referrals and outgoing_links {sites_total, top_sites [{domain, icon, share}], top_categories [{category, share}]}, display_ads {publishers_total, ad_networks_total, top_publishers [{domain, icon, share}], recent_ads [{width, height, active_days}], more_recent_ads}, no_data, notes";
const FIELDS =
  "requested is the domain looked up; a note says so when the input carried more, or when Similarweb's page for it leads to another domain (then given as domain). traffic.visits is the estimate for snapshot_month and visits_change its change on the month before; traffic.history lists the months the page charts; chart_height is a bar's height as a fraction of chart_scale, not a visit count. ranks: change is previous_rank minus rank (positive is a move up); neighbours are the sites ranked next to it. traffic_sources: the channels in Similarweb's order; the free page shows the leading channel's share only, so the others carry none. company: Similarweb's ranges (no maximum is an open range, e.g. 10,001+); revenue_currency as given, never assume one. similar_sites: affinity 1 is the closest.";
const HIDDEN =
  "Rows Similarweb hides on its free page (some referring, outgoing and publisher sites) are left out, with every total as the page gives it; recent display ads give size and active days, not their images. A section Similarweb shows no data for is named in no_data, with a note.";
const NOT_FOUND =
  "A domain Similarweb shows no estimate for is a charged 404: one answer covers a domain it does not know and a site with too little traffic for an estimate (its page shows no data under about 5,000 monthly visits).";
const TIME = "Usually 2 to 8 s; allow 90 s.";
const SLOW = "Allow a client timeout of at least 90 s.";
const CREDITS = "2 credits per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Similarweb.";

export function registerSimilarwebTools(server: McpServer, getClient: () => ScavioClient) {
  server.tool(
    "get_similarweb_website",
    `One website's estimated monthly visits, traffic channels, global, country and category ranks, top countries, audience and similar sites, as ${SITE} estimates them on its free public page, by domain or any link to the site, with its engagement, category, company profile, search shares and top keywords, social networks, interests, technologies, referring and outgoing sites and display ads. For competitor and market research, sizing a store or marketplace before selling there, lead scoring and account research, keyword discovery and benchmarking a site month over month. ${ESTIMATES} Returns ${RETURNS}. ${FIELDS} ${HIDDEN} ${NOT_FOUND} Not offered: other channels' shares, months before the ones charted, ad images, anything behind a Similarweb sign-in, more than one domain per call. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      domain: z.string().min(1).max(1000)
        .describe("The site to look up: a domain (e.g. walmart.com, careers.walmart.com) or a link to it (e.g. https://www.rei.com/c/camping-and-hiking). Looked up as the hostname, lower case, without the scheme, www., port, path or query; a subdomain is kept, since Similarweb gives some subdomains their own estimate. An IP address, localhost or anything that is not a public hostname is refused."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/similarweb/website", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );
}
