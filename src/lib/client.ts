import { env } from "./env.js";
import { ApiError } from "./errors.js";
import { withSlot } from "./slots.js";
import { SERVER_VERSION } from "./version.js";

export const USER_AGENT = `scavio-mcp/${SERVER_VERSION}`;

/**
 * Local npx installs run over stdio; the hosted server (mcp.scavio.dev) runs
 * over HTTP. The API logs this header per call, so the two are told apart.
 */
export const CLIENT_SOURCE = env.TRANSPORT === "http" ? "scavio-mcp-remote" : "scavio-mcp";
/** Calls made through /mcp in search mode, its default; a connection that names its platforms is CLIENT_SOURCE. */
export const SEARCH_MODE_CLIENT_SOURCE = "scavio-mcp-search";
/** Calls made through the /chatgpt endpoint (the ChatGPT / Codex plugin). */
export const CHATGPT_CLIENT_SOURCE = "scavio-mcp-chatgpt";
/** Calls made through the /claude endpoint (the Claude directory plugin). */
export const CLAUDE_CLIENT_SOURCE = "scavio-mcp-claude";

export const GEMINI_CLIENT_SOURCE = "scavio-mcp-gemini";
/** Calls made through the /perplexity endpoint (the Perplexity Plugins marketplace connector). */
export const PERPLEXITY_CLIENT_SOURCE = "scavio-mcp-perplexity";
/** Calls made through the /manus endpoint (the Manus connector catalog). */
export const MANUS_CLIENT_SOURCE = "scavio-mcp-manus";
/** Calls made through the /mistral endpoint (the Mistral Vibe, formerly Le Chat, connector). */
export const MISTRAL_CLIENT_SOURCE = "scavio-mcp-mistral";
/** Calls made through the /openbot endpoint (the OpenBot Marketplace app). */
export const OPENBOT_CLIENT_SOURCE = "scavio-mcp-openbot";
/** Calls made through the /muse endpoint (the Meta Muse Connector Platform directory). */
export const MUSE_CLIENT_SOURCE = "scavio-mcp-muse";
/** Calls made through the /grokbuild endpoint (the Grok Build, formerly Cursor, marketplace plugin; Grok Bot reads the same marketplace). */
export const GROKBUILD_CLIENT_SOURCE = "scavio-mcp-grokbuild";

export class ScavioClient {
  private baseUrl: string;
  private apiKey: string;
  private source: string;
  private pluginSecret?: string;

  /** pluginSecret proves to the API that the call came through an app plugin (10 calls at once on every plan). */
  constructor(apiKey: string, source: string = CLIENT_SOURCE, pluginSecret?: string) {
    this.baseUrl = env.SCAVIO_API_BASE_URL;
    this.apiKey = apiKey;
    this.source = source;
    this.pluginSecret = pluginSecret;
  }

  private request<T>(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
    return withSlot(this.apiKey, () => this.send<T>(method, path, body, extraHeaders));
  }

  private async send<T>(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
        "User-Agent": USER_AGENT,
        "X-Client-Source": this.source,
        ...(this.pluginSecret ? { "X-Scavio-Plugin": this.pluginSecret } : {}),
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    if (!response.ok) {
      const text = await response.text();
      let message: string;
      let billingUrl: string | undefined;
      let body: Record<string, unknown> | undefined;
      try {
        const json = JSON.parse(text);
        // The Custom Search compatible endpoint answers errors in Google's
        // envelope: { error: { code, message, details } }.
        const env = json?.error && typeof json.error === "object" ? json.error : null;
        message = env ? (env.message ?? text) : (json.error ?? json.message ?? text);
        if (typeof json.billing_url === "string") billingUrl = json.billing_url;
        else if (typeof env?.details?.billing_url === "string") billingUrl = env.details.billing_url;
        if (json && typeof json === "object" && !Array.isArray(json)) body = env?.details ? { ...env.details, message: env.message } : json;
      } catch {
        message = text;
      }
      throw new ApiError(response.status, message, undefined, billingUrl, body);
    }

    return response.json() as Promise<T>;
  }

  async get<T>(path: string): Promise<T> {
    return this.request<T>("GET", path);
  }

  async post<T>(path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    return this.request<T>("POST", path, body, headers);
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>("DELETE", path);
  }
}
