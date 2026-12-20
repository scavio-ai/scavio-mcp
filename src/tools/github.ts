import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/github/*: 13 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerGithubTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/github/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_github_issue",
    "A single issue or pull request. 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("An issue/PR URL (.../issues/<n> or .../pull/<n>) or <owner>/<repo>#<n>"),
    },
    post("issue"),
  );

  server.tool(
    "get_github_issue_comments",
    "The comments on an issue or pull request. 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("An issue/PR URL (.../issues/<n> or .../pull/<n>) or <owner>/<repo>#<n>"),
      since: z.string().optional()
        .describe("ISO8601; only comments updated at or after this time."),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1-100."),
      page: z.number().int().min(1).optional()
        .describe("Page number, 1-based."),
    },
    post("issue/comments"),
  );

  server.tool(
    "get_github_profile",
    "A GitHub user's public profile. 1 credit.",
    {
      handle: z.string().min(1).max(200)
        .describe("GitHub username, @handle, or a github.com/<user> URL"),
    },
    post("profile"),
  );

  server.tool(
    "get_github_profile_repos",
    "A user's repositories, paginated and sortable. 1 credit.",
    {
      handle: z.string().min(1).max(200)
        .describe("GitHub username, @handle, or a github.com/<user> URL"),
      type: z.enum(["all", "owner", "member"]).optional()
        .describe("Repo affiliation filter."),
      sort: z.enum(["created", "updated", "pushed", "full_name"]).optional()
        .describe("Sort field. Default updated."),
      direction: z.enum(["asc", "desc"]).optional()
        .describe("Sort direction."),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1-100."),
      page: z.number().int().min(1).optional()
        .describe("Page number, 1-based."),
    },
    post("profile/repos"),
  );

  server.tool(
    "get_github_repo",
    "A repository's stars, forks, issues, license, topics and metadata. 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
    },
    post("repo"),
  );

  server.tool(
    "get_github_repo_dossier",
    "A composite repository profile: core metadata, README excerpt, latest releases, top issues, language breakdown, top contributors and weekly activity. 5 credits.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
    },
    post("repo/dossier"),
  );

  server.tool(
    "get_github_repo_issues",
    "A repository's issues (pull requests filtered out by default). 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
      type: z.enum(["issue", "pr", "all"]).optional()
        .describe("issue (default, PRs filtered out), pr, or all."),
      state: z.enum(["open", "closed", "all"]).optional()
        .describe("Issue state. Default open."),
      labels: z.string().optional()
        .describe("Comma-separated label names."),
      sort: z.enum(["created", "updated", "comments"]).optional(),
      direction: z.enum(["asc", "desc"]).optional(),
      since: z.string().optional()
        .describe("ISO8601; only issues updated at or after this time."),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1-100."),
      page: z.number().int().min(1).optional()
        .describe("Page number, 1-based."),
    },
    post("repo/issues"),
  );

  server.tool(
    "get_github_repo_readme",
    "A repository's README as decoded markdown. 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
    },
    post("repo/readme"),
  );

  server.tool(
    "get_github_repo_releases",
    "A repository's releases with assets and download counts. 1 credit.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1-100."),
      page: z.number().int().min(1).optional()
        .describe("Page number, 1-based."),
    },
    post("repo/releases"),
  );

  server.tool(
    "get_github_repo_top_issues",
    "A repository's most-reacted open issues (reaction-ranked). 5 credits.",
    {
      url: z.string().min(1).max(400)
        .describe("A github.com/<owner>/<repo> URL or a bare <owner>/<repo>"),
      sort: z.enum(["reactions", "comments"]).optional()
        .describe("Rank by reactions (default) or comments."),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Number of issues, default 10."),
    },
    post("repo/top-issues"),
  );

  server.tool(
    "search_github",
    "Search repositories, users, issues, code or commits. 1 credit.",
    {
      query: z.string().min(1).max(500)
        .describe("Free-text GitHub search query."),
      type: z.enum(["repositories", "users", "issues", "code", "commits"]).optional()
        .describe("Search vertical. Default repositories."),
      sort: z.string().optional()
        .describe("GitHub sort field (e.g. stars, forks, updated, reactions)."),
      order: z.enum(["asc", "desc"]).optional(),
      per_page: z.number().int().min(1).max(100).optional()
        .describe("Items per page, 1-100."),
      page: z.number().int().min(1).optional()
        .describe("Page number, 1-based."),
    },
    post("search"),
  );

  server.tool(
    "get_github_user_email",
    "Resolve a GitHub username to public commit email(s) via commit-metadata OSINT. Flags @users.noreply.github.com addresses. 2 credits.",
    {
      handle: z.string().min(1).max(200)
        .describe("GitHub username, @handle, or a github.com/<user> URL"),
    },
    post("user/email"),
  );

  server.tool(
    "get_github_user_profile_velocity",
    "A user's public-activity velocity: event counts, active days, events/week and most-active repo over the last 90 days. 10 credits.",
    {
      handle: z.string().min(1).max(200)
        .describe("GitHub username, @handle, or a github.com/<user> URL"),
      depth: z.enum(["quick", "default", "deep"]).optional()
        .describe("quick = 1 page of events, default/deep = up to 3 (GitHub caps the public feed at 300 events / 90 days)."),
    },
    post("user/profile-velocity"),
  );
}
