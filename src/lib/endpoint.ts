import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "./client.js";
import { handleApiError } from "./tool-error.js";
import { trimResponse, type TrimOptions } from "./trim-response.js";

/** The one paging input of the endpoints that answer next_cursor. */
export const cursor = () => z.string().optional()
  .describe("next_cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page.");

/**
 * Handlers for the POST endpoints under `base`. A `count` input is a cap on what
 * the model reads (with `listKeys`), not a request parameter, so it is not posted.
 */
export const postTo = (getClient: () => ScavioClient, base: string) =>
  (path: string, opts: Omit<TrimOptions, "limit"> = {}) =>
    async (params: Record<string, unknown>) => {
      try {
        const { count, ...body } = params;
        const capped = opts.listKeys !== undefined && typeof count === "number";
        const data = await getClient().post(base + path, capped ? body : params);
        return trimResponse(data, { ...opts, limit: capped ? count : undefined });
      } catch (err) {
        return handleApiError(err);
      }
    };

/** Registers single tools of a src/tools/v1/ file, for the endpoints without a v2, so they are defined once. */
export const oneOf = (register: (server: McpServer, getClient: () => ScavioClient) => void, server: McpServer, getClient: () => ScavioClient) =>
  (wanted: string): void =>
    register({ tool: (name: string, ...rest: unknown[]) => (name === wanted ? (server.tool as (...args: unknown[]) => unknown)(name, ...rest) : undefined) } as unknown as McpServer, getClient);
