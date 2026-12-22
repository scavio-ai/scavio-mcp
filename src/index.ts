#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { env } from "./lib/env.js";
import { CLIENT_SOURCE, SEARCH_MODE_CLIENT_SOURCE, ScavioClient } from "./lib/client.js";
import { SERVER_VERSION } from "./lib/version.js";
import { registerAllTools, PLATFORM_KEYS, DEFAULT_PLATFORMS } from "./tools/index.js";
import { HOSTS, type HostProfile } from "./hosts/index.js";
import { createRequestServer, type RequestContext, type ToolSet } from "./lib/tool-registry.js";
import { hostToolSet, platformToolSet } from "./tools/shared.js";
import { SEARCH_MODE_INSTRUCTIONS, loadCatalog, searchModeToolSet, searchScope, usesSearchMode } from "./tools/catalog.js";
import { notAuthorizedFor } from "./tools/chatgpt-app.js";

const SERVER_NAME = "scavio-mcp";
const STARTED_AT = new Date().toISOString();

if (env.TRANSPORT === "stdio") {
  await startStdio();
} else {
  await startHttp();
}

async function startStdio() {
  const { StdioServerTransport } = await import(
    "@modelcontextprotocol/sdk/server/stdio.js"
  );

  const apiKey = env.SCAVIO_API_KEY;
  if (!apiKey) {
    console.error("SCAVIO_API_KEY is required for stdio transport");
    process.exit(1);
  }

  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const client = new ScavioClient(apiKey);
  const platforms = registerAllTools(server, () => client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `${SERVER_NAME} v${SERVER_VERSION} started (stdio) - platforms: ${platforms.join(", ") || "none"}` +
      `${env.SCAVIO_PLATFORMS ? "" : " (default set; set SCAVIO_PLATFORMS=all for every platform)"}`,
  );
}

async function startHttp() {
  const { Hono } = await import("hono");
  type Context = import("hono").Context;
  const { serve } = await import("@hono/node-server");
  const { WebStandardStreamableHTTPServerTransport } = await import(
    "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
  );
  const { authApp } = await import("./auth/routes.js");

  const app = new Hono();

  // Health / info endpoints
  app.get("/", (c) =>
    c.json({
      status: "ok",
      server: SERVER_NAME,
      version: SERVER_VERSION,
      // Same version, new started_at = the process died and came back. The API
      // worker's surface probe alerts on repeats.
      started_at: STARTED_AT,
      platforms: PLATFORM_KEYS,
      default_platforms: DEFAULT_PLATFORMS,
    }),
  );
  app.get("/health", (c) => c.json({ status: "ok" }));

  // Glama directory ownership claim; must stay in place to keep the listing verified.
  app.get("/.well-known/glama.json", (c) =>
    c.json({
      $schema: "https://glama.ai/mcp/schemas/connector.json",
      claim: "glama_claim_fNJqMMssWxtODfRrgf2jT_07_SnFry23",
    }),
  );

  // Mount OAuth routes (well-known, authorize, token, register, callback)
  app.route("/", authApp);

  // OpenAI plugin directory domain verification: the portal shows a token
  // that must be served here as plain text, nothing else.
  app.get("/.well-known/openai-apps-challenge", (c) =>
    env.OPENAI_APPS_CHALLENGE ? c.text(env.OPENAI_APPS_CHALLENGE) : c.text("Not Found", 404),
  );

  // Muse Connector Platform server verification. The token is public (it is in the
  // URL); a new challenge in the portal means a new token here.
  const MUSE_CHALLENGE = "79142ad1c942dee7ee344453c6fa03b6f2c29e5f99d49f6345fad3fcdd7eb788";
  app.get(`/.well-known/muse-challenge/${MUSE_CHALLENGE}`, (c) => c.text(`muse-challenge=${MUSE_CHALLENGE}`));

  /** What one request is served: the tool set, who is calling, and the server instructions. */
  const endpoint = async (c: Context, host: HostProfile | null, apiKey: string): Promise<[ToolSet, RequestContext, string?]> => {
    if (host) {
      // Fixed, reviewed tool set; per-connection options do not apply.
      const client = new ScavioClient(apiKey, host.clientSource, host.moreCallsAtOnce ? env.PLUGIN_CALL_SECRET : undefined);
      return [await hostToolSet(host), { client, source: host.clientSource, notAuthorized: notAuthorizedFor(host.register.app), outOfCredits: host.outOfCredits }, host.instructions];
    }
    // A hosted remote has no per-user env var, so /mcp takes its options per connection.
    const platforms = c.req.header("x-scavio-platforms") ?? c.req.query("platforms");
    const mode = c.req.header("x-scavio-mode") ?? c.req.query("mode");
    if (usesSearchMode(mode, platforms ?? env.SCAVIO_PLATFORMS)) {
      const client = new ScavioClient(apiKey, SEARCH_MODE_CLIENT_SOURCE);
      return [await searchModeToolSet(), { client, source: SEARCH_MODE_CLIENT_SOURCE, platforms: searchScope(platforms) }, SEARCH_MODE_INSTRUCTIONS];
    }
    return [await platformToolSet(platforms ?? env.SCAVIO_PLATFORMS), { client: new ScavioClient(apiKey), source: CLIENT_SOURCE }];
  };

  // host = null is the default /mcp endpoint; otherwise an AI-app directory endpoint (src/hosts/).
  const handleMcp = async (c: Context, host: HostProfile | null) => {
    // Dual auth: OAuth bearer (the issued token is the user's API key) or a raw API key.
    const apiKey =
      c.req.header("x-api-key") ??
      c.req.header("authorization")?.replace("Bearer ", "") ??
      c.req.query("api_key");

    if (!apiKey) {
      // Return 401 with OAuth discovery for OAuth-capable clients
      const resourceMetadataUrl = `${env.ISSUER_URL}/.well-known/oauth-protected-resource/${host?.id ?? "mcp"}`;
      c.header(
        "WWW-Authenticate",
        `Bearer resource_metadata="${resourceMetadataUrl}"`
      );
      return c.json({ error: "Unauthorized" }, 401);
    }

    const server = createRequestServer({ name: SERVER_NAME, version: SERVER_VERSION }, ...(await endpoint(c, host, apiKey)));

    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  };

  app.post("/mcp", (c) => handleMcp(c, null));
  // One endpoint per AI-app directory listing (/chatgpt, /claude, ...): src/hosts/.
  for (const host of HOSTS) app.post(`/${host.id}`, (c) => handleMcp(c, host));

  // Build the listed sets now, so a broken one shows in the deploy log and no user waits for it.
  for (const host of HOSTS) {
    await hostToolSet(host).catch((err) => console.error(`[scavio-mcp] /${host.id} tool set failed to build:`, err));
  }
  await platformToolSet(env.SCAVIO_PLATFORMS).catch((err) => console.error("[scavio-mcp] /mcp tool set failed to build:", err));
  await loadCatalog().catch((err) => console.error("[scavio-mcp] tool catalog failed to build:", err));

  serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    console.error(`${SERVER_NAME} v${SERVER_VERSION} started (http) on port ${info.port}`);
    if (env.MCP_AUTH_SECRET) {
      console.error(`OAuth enabled (issuer: ${env.ISSUER_URL})`);
    } else {
      console.error("OAuth disabled (MCP_AUTH_SECRET not set)");
    }
  });
}
