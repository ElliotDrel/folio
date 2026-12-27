# Folio architecture

One Cloudflare Worker serves two hosts. `folio.elliotdrel.com` is the app, API, MCP server and share pages. `folio-content.elliotdrel.com` serves only sandboxed page files. What we agreed to build is in [PLAN.md](PLAN.md).

## Layout

| Path                                | Holds                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `shared/types.ts`                   | JSON shapes used by the Worker and the React app. The contract.         |
| `migrations/`                       | D1 schema. Add a new file to change it once the site is live.           |
| `worker/index.ts`                   | Entry: host separation, OAuth provider, router, security headers, cron. |
| `worker/ctx.ts`, `worker/router.ts` | Request context, `Actor`, route table types.                            |
| `worker/routes/`                    | HTTP handlers. Parse, call a service, return JSON. No SQL.              |
| `worker/services/`                  | All logic and SQL. Used by both routes and MCP tools.                   |
| `worker/mcp/`                       | MCP server, tools and design guide.                                     |
| `worker/lib/`                       | Small helpers with no Folio knowledge.                                  |
| `src/`                              | React and Tailwind app for the owner.                                   |
| `public/_folio/bridge.js`           | Script added to every HTML page. Choices, selection, scroll, answers.   |

## Rules

- Every service that changes data takes an `Actor` and checks its permission. Routes and tools never check by hand.
- Everything is private unless a route is listed as public below.
- R2 keys are `files/{pageId}/{uploadId}/{name}`. `uploadId` is random. Nothing is ever overwritten.
- A publish writes files to R2 first, then commits one D1 batch: version, page row, search row. If the batch fails, delete only this upload's keys. After the batch commits, nothing may delete them.
- The version number is assigned inside the batch from `pages.latest`, guarded by `base_version`. A lost race returns 409 with the current version.
- Work after the commit (live events, browser checks, preview image) runs in `waitUntil` and can never fail a publish.
- Errors are `HttpError(status, message)` and become `{ "error": message }`. Messages say what to do next, because agents read them.
- The free plan allows 10 ms of CPU per request. Stream, use HTMLRewriter, and leave diffing to the browser.

## What a page can and cannot do to the owner

Agents follow the owner's comments, and page scripts are not trusted. So a page can only suggest text.

- Every message from a page goes through `src/lib/bridge.ts`, which checks and caps it and removes invisible characters. No message files a comment.
- Only a press on a button that Folio draws outside the frame files one. It sends exactly the text on screen, and all of an answer has to have been on screen first.
- `src/lib/guard.ts` ignores a press until what the button stands for has been on screen, unchanged, for a moment.
- The bridge sends answers to Folio only at `/p/...`, the owner's viewer. On shared pages, and without a parent, it draws its own bar with "Copy reply".
- Homepage previews run with `sandbox="allow-scripts"` and are inert. The list never moves a card in the document, because moving a frame loads it again.

Try all of it with `npx vite --mode mock` and `?mock`. The page "A page that misbehaves" sends hostile messages.

## Ids and URLs

Page id: 10 base32 characters. Share id: 12 base32 characters, unrelated to the page id.

| App URL                                                                                    | Guard         | Purpose                                                                                                     |
| ------------------------------------------------------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------- |
| `/`, `/settings`, `/login`, `/setup`, `/{id}`, `/{id}/v{n}`, `/{id}/compare`, `/authorize` | app shell     | React app. The shell holds no data.                                                                         |
| `/{id}/raw`, `/{id}/v{n}/raw`, `/{id}/md`, `/{id}/v{n}/md`                                 | session       | Entry file as is, or as Markdown.                                                                           |
| `/s/{shareId}`                                                                             | public        | Share page, server-rendered. `POST` unlocks a password. 404 unknown, 410 off, expired or page in the trash. |
| `/s/{shareId}/md`                                                                          | public        | "Copy for my AI" text. Same checks as the share page.                                                       |
| `/s/{shareId}/preview.png?v={n}`                                                           | public        | Preview image. Never for password links.                                                                    |
| `/s/{shareId}/view`                                                                        | public        | `POST` beacon that counts a view.                                                                           |
| `/robots.txt`, `/sitemap.xml`                                                              | public        | The sitemap lists live, Google-visible links without a password.                                            |
| `/u/{secret}`                                                                              | the secret    | `PUT` or `POST` a file to a one-time upload link.                                                           |
| `/d/{signed}`                                                                              | the signature | Download a page file for editing. 15 minutes.                                                               |
| `/mcp`, `/token`, `/register`, `/.well-known/*`                                            | OAuth         | MCP and OAuth.                                                                                              |
| `/api/live`                                                                                | session       | WebSocket of `LiveEvent`.                                                                                   |

| Content URL                | Purpose                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| `/p/{viewToken}/{path*}`   | A page version for the owner. The token is signed for one version and lasts about 12 hours. |
| `/s/{shareId}/{n}/{path*}` | A shared version. 404 unless `n` is the version the link shows now.                         |
| `/g/{grant}/{n}/{path*}`   | The same for unlocked password links. The grant is signed and lasts 2 hours.                |

## Owner API

All need a session. Bodies and results are the types in `shared/types.ts`.

| Method and path                                            | Body                                                   | Result                              |
| ---------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| `GET /api/me` (public)                                     |                                                        | `Me`                                |
| `POST /api/auth/setup` (public)                            | `{ token }`                                            | `Me`, sets the session              |
| `POST /api/auth/login/begin`, `/finish` (public)           | WebAuthn                                               | options, then `Me`                  |
| `POST /api/auth/logout`                                    |                                                        | `Me`                                |
| `GET /api/passkeys`, `DELETE /api/passkeys/{id}`           |                                                        | `PasskeyInfo[]`                     |
| `POST /api/passkeys/begin`, `/finish`                      | WebAuthn, `{ name }`                                   | options, then `PasskeyInfo[]`       |
| `GET /api/pages?q=&tag=&filter=all\|shared\|trash&cursor=` |                                                        | `PageList`                          |
| `GET /api/pages/{id}`                                      |                                                        | `PageDetail`                        |
| `PATCH /api/pages/{id}`                                    | `{ title?, tags?, pinned? }`                           | `PageDetail`                        |
| `DELETE /api/pages/{id}`                                   |                                                        | `{ ok }`, moves to the trash        |
| `POST /api/pages/{id}/recover`                             |                                                        | `PageDetail`                        |
| `POST /api/pages/{id}/restore`                             | `{ version }`                                          | `PageDetail`                        |
| `GET /api/pages/{id}/versions/{n}/markdown`                |                                                        | `{ markdown, truncated }`           |
| `POST /api/pages/{id}/comments`                            | `{ body, version, quote?, parentId? }`                 | `CommentInfo[]`                     |
| `PATCH /api/comments/{id}`                                 | `{ resolved }`                                         | `CommentInfo[]` of the page         |
| `DELETE /api/comments/{id}`                                |                                                        | `CommentInfo[]` of the page         |
| `POST /api/pages/{id}/shares`                              | `ShareInput`                                           | `ShareInfo`, or 409 `ShareBlocked`  |
| `PATCH /api/shares/{id}`                                   | `ShareInput`                                           | `ShareInfo`, or 409 `ShareBlocked`  |
| `GET /api/settings`, `PATCH /api/settings`                 | `Partial<Settings>`                                    | `Settings`                          |
| `GET /api/connections`                                     |                                                        | `Connection[]`                      |
| `PATCH /api/connections/{id}`                              | `{ name?, canPublish?, canShare?, canDelete? }`        | `Connection[]`                      |
| `DELETE /api/connections/{id}`                             |                                                        | `Connection[]`, disconnects at once |
| `GET /api/oauth/request?…`                                 | the client's query, unchanged                          | `ConsentRequest`                    |
| `POST /api/oauth/decision`                                 | `{ handle, approve, canPublish, canShare, canDelete }` | `{ redirect }`                      |

## MCP tools

| Tool                                                                                                                            | Permission     |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `get_design_guide`, `search_pages`, `get_page`, `read_page`, `list_comments`                                                    | any connection |
| `create_upload_link`, `publish_file` (ChatGPT), `edit_page`, `update_page`, `restore_version`, `add_comment`, `resolve_comment` | publish        |
| `share_page`, `update_share`                                                                                                    | share          |
| `delete_page`                                                                                                                   | delete         |

No tool accepts a whole page as text. `create_upload_link` returns a one-time link and the agent sends its file there. `publish_file` takes a ChatGPT file reference and downloads it from OpenAI's file hosts only.
