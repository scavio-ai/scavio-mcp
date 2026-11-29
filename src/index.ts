#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { env } from "./lib/env.js";
import { ScavioClient, CHATGPT_CLIENT_SOURCE, CLAUDE_CLIENT_SOURCE } from "./lib/client.js";
import { SERVER_VERSION } from "./lib/version.js";
import { registerAllTools, registerChatgptAppTools, registerClaudeDirectoryTools, PLATFORM_KEYS, DEFAULT_PLATFORMS } from "./tools/index.js";

const SERVER_NAME = "scavio-mcp";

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

  type Profile = "default" | "chatgpt" | "claude";
  const handleMcp = async (c: Context, profile: Profile) => {
    // Dual auth: OAuth bearer (the issued token is the user's API key) or a raw API key.
    const apiKey =
      c.req.header("x-api-key") ??
      c.req.header("authorization")?.replace("Bearer ", "") ??
      c.req.query("api_key");

    if (!apiKey) {
      // Return 401 with OAuth discovery for OAuth-capable clients
      const resourceMetadataUrl = `${env.ISSUER_URL}/.well-known/oauth-protected-resource/${profile === "default" ? "mcp" : profile}`;
      c.header(
        "WWW-Authenticate",
        `Bearer resource_metadata="${resourceMetadataUrl}"`
      );
      return c.json({ error: "Unauthorized" }, 401);
    }

    const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
    const client =
      profile === "chatgpt" ? new ScavioClient(apiKey, CHATGPT_CLIENT_SOURCE)
      : profile === "claude" ? new ScavioClient(apiKey, CLAUDE_CLIENT_SOURCE)
      : new ScavioClient(apiKey);
    if (profile === "chatgpt") {
      // Fixed, reviewed tool set; per-connection platform overrides do not apply.
      registerChatgptAppTools(server, () => client);
    } else if (profile === "claude") {
      registerClaudeDirectoryTools(server, () => client);
    } else {
      // A hosted remote has no per-user env var, so the allowlist is selectable
      // per connection. Falls back to SCAVIO_PLATFORMS, then to the default set.
      const platforms =
        c.req.header("x-scavio-platforms") ?? c.req.query("platforms") ?? env.SCAVIO_PLATFORMS;
      registerAllTools(server, () => client, platforms);
    }

    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  };

  app.post("/mcp", (c) => handleMcp(c, "default"));
  // The endpoint submitted to the ChatGPT / Codex plugin directory.
  app.post("/chatgpt", (c) => handleMcp(c, "chatgpt"));
  // The endpoint the Claude directory plugin connects to (see tools/claude-directory.ts).
  app.post("/claude", (c) => handleMcp(c, "claude"));

  serve({ fetch: app.fetch, port: env.PORT }, (info) => {
    console.error(`${SERVER_NAME} v${SERVER_VERSION} started (http) on port ${info.port}`);
    if (env.MCP_AUTH_SECRET) {
      console.error(`OAuth enabled (issuer: ${env.ISSUER_URL})`);
    } else {
      console.error("OAuth disabled (MCP_AUTH_SECRET not set)");
    }
  });
}
