import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Discord: 3 endpoints under /api/v1/discord/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerDiscordTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/discord/");

  server.tool(
    "get_discord_servers",
    "Servers in Discord's public directory, 20 a page, with member and online counts. 1 credit (2 from January 31, 2027) per page. Filter by one category. There is no keyword search, and messages and members are never returned.",
    {
      category: z.enum(["gaming", "entertainment", "education", "music", "science-and-tech"]).optional().describe("Directory category. Leave out for all of them."),
      cursor: cursor(),
    },
    post("servers"),
  );

  server.tool(
    "get_discord_server",
    "On Discord, one public server by invite code or invite link: member and online counts, description, boosts, feature flags, images and the channel the invite opens. 1 credit. A server id works only when the server has its public widget on.",
    {
      invite: z.string().min(1).describe("Invite code, invite link (https://discord.gg/midjourney), or server id."),
    },
    post("server"),
  );

  server.tool(
    "get_discord_server_widget",
    "On Discord, the public widget of a server by its id: how many members are online, the public voice channels and an instant invite link. 3 credits (5 from January 31, 2027). Works only for servers that have turned the widget on.",
    {
      server_id: z.string().min(1).describe("Discord server id, 17 to 20 digits. The server must have its public widget turned on. Example: 267624335836053506."),
    },
    post("server/widget"),
  );
}
