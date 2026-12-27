# Folio: agreed plan

Last updated 2026-12-27. Decisions are Elliot's unless marked "proposed".

## Name

- The project, repo, MCP connection and address all use Folio: `folio.elliotdrel.com`.
- Not called "artifacts", so agents don't confuse it with Claude's own Artifacts.

## Base

- Adapt [9artifacts](https://github.com/dinhkarate/9artifacts), Cloudflare edition (MIT). Workers, D1, R2, plus a Durable Object for live updates.
- Cut: Go server and Go CLI, PowerPoint export, themes, Tailscale build.
- App at `folio.elliotdrel.com`; page content isolated at `folio-content.elliotdrel.com`. No `workers.dev`.

## Connection

- MCP only. No CLI. One MCP server with OAuth for Claude Code, Codex, T3 Code, claude.ai and ChatGPT.
- Elliot's rule: agents write the page to a file, then send the file. No publish tool takes raw HTML.
- Agreed, how the file travels (a remote server can't open a path on the agent's computer, as T3 Code's local `html_preview` can):
  - Claude Code, Codex, T3 Code, claude.ai: the MCP returns a one-time upload link and the agent sends the file to it from disk.
  - ChatGPT: a file argument (`_meta["openai/fileParams"]`). ChatGPT passes a temporary `download_url` and our server fetches it. Restrict that fetch to OpenAI's file hosts.
- claude.ai setup, once: Settings > Capabilities > Use the internet while making files > Allowed websites, add `folio.elliotdrel.com`. Not offered on the Free plan.
- Claude's own file passing (`io.modelcontextprotocol/files`) only works for connectors in its public directory, and Codex blocks `openai/fileParams` for custom servers. Revisit if either opens up.
- To change a page: download the file, edit it, send it back. A replace-this-text tool is the fallback for agents that can't download, such as ChatGPT in a new chat.
- Test claude.ai and ChatGPT on Elliot's accounts early. Unverified: ChatGPT file passing with a custom server, and which ChatGPT plans allow custom MCP servers (OpenAI's docs conflict).
- Sources: [Claude file transfers](https://claude.com/docs/connectors/building/files), [Claude network access](https://claude.com/docs/cowork/guide/network-access), [OpenAI file inputs](https://developers.openai.com/plugins/reference.md), [Sanity's write-up](https://www.sanity.io/engineering/what-half-a-million-agent-uploads-taught-us-about-files-in-mcp).

## Stack

- TypeScript on Cloudflare: Workers, D1 with SQLite full-text search (FTS5), R2 for page files, Durable Objects for live updates, the browser service for preview images.
- Passkey sign-in and MCP OAuth from 9artifacts. Vitest for tests.
- The interface is rebuilt in React and Tailwind to match elliotdrel.com. Shared pages stay lightweight.
- Free plan expected. Ask Elliot before anything costs money.

## Pages

- Private by default. Passkey sign-in. Signed-out visitors see a quiet "Sign in".
- `/{id}` is the latest version, `/{id}/v3` is a fixed version, `/s/{id}` is a share link.
- Open pages update instantly and keep scroll position. An old version on screen stays put.
- Version history, compare two versions, restore an old one, and which agent and chat made each.
- Comments that agents read, fix and resolve. Tap a choice, then copy the reply.
- Raw HTML and Markdown for agents. "Copy for my AI" button.
- Two agents can't overwrite each other. Retries don't create duplicate versions.

## Dashboard

- All pages, with full-text search over title and content. Agents use the same search.
- Filter to shared pages. View counts per shared page: total, and approximate unique people, ignoring bots and Elliot.
- Settings hold the share defaults.

## Sharing

- A share link shows one version only. It can be moved to the latest version without changing the URL.
- Default: on Google, in the sitemap, never expires. Each link can override, by Elliot in the page header or by an agent.
- On expiry or turn-off: the link stops working (410) and leaves the sitemap at once.
- Links with a password stay off Google.
- elliotdrel.com header on shared pages. Preview image and title for iMessage.
- Scan for keys and private details before a link is created. The agent says the page becomes public.

## Quality and safety

- Design guide served to agents: answer first, phone first. Elliot approves the text.
- Upload check for phone overflow, tiny text and blocked content. Warns only.
- Separate agent permissions for publishing, sharing and deleting.

## Not building

Alerts when a link is opened, view limits, public gallery, recipient comments, reading-time analytics, email gate, CLI.

## 9artifacts bugs to fix

- Error right after a publish saves deletes that version's files and can block later updates (`cloudflare/src/api.ts`, `createArtifact` and `addVersion`).
- Reads over 400,000 bytes are cut with no warning (`cloudflare/src/mcp.ts`, `read_artifact`).
- `CONTENT_URL=auto` drops the separate content address on a custom domain (`cloudflare/src/env.ts`).

## Build order

1. Private site live with sign-in, MCP and the bug fixes. Connect Claude Code, then claude.ai and ChatGPT.
2. Dashboard, search, versions, instant updates, comments.
3. Share links: Google, sitemap, expiry, previews, header, view counts, secret scan.
4. Design guide, upload check, security review, and a real iMessage test.
