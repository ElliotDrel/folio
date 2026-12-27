import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import type { Connection, ConsentRequest, ShareInput } from "../shared/types.ts";
import type { Actor, Ctx } from "../worker/ctx.ts";
import worker from "../worker/index.ts";
import { b64url, sha256 } from "../worker/lib/util.ts";
import { requirePermission } from "../worker/services/connections.ts";

vi.hoisted(() => vi.resetModules());
vi.mock("../worker/services/pages.ts", () => ({
	getVersion: async (_: Ctx, id: string) =>
		id === "abcdefghij"
			? {
					n: 3,
					markdown: "hello world",
					markdownTruncated: false,
					entry: "index.html",
					files: [{ name: "index.html", key: "test" }],
				}
			: null,
	trashPage: async (_: Ctx, actor: Actor) => requirePermission(actor, "delete"),
}));
vi.mock("../worker/services/uploads.ts", () => ({
	createUploadLink: async (c: Ctx, actor: Actor) => {
		requirePermission(actor, "publish");
		return { url: `${c.publicUrl}/u/example`, expiresAt: 1000 };
	},
}));
vi.mock("../worker/services/shares.ts", async (importOriginal) => {
	const original = await importOriginal<typeof import("../worker/services/shares.ts")>();
	return {
		...original,
		createShare: async (_: Ctx, actor: Actor, id: string, input: ShareInput) => {
			requirePermission(actor, "share");
			if (!input.acceptFindings)
				throw new original.ShareBlockedError([{ kind: "email", preview: "a@...", line: 1, file: "index.html" }]);
			return { pageId: id, url: "https://folio.example/s/abcdefghijkl" };
		},
		updateShare: async (_: Ctx, actor: Actor, id: string, input: ShareInput) => {
			requirePermission(actor, "share");
			return { id, state: input.on ? "live" : "off" };
		},
	};
});
const origin = "https://folio.example";
const redirect_uri = "https://client.example/callback";
const code_verifier = "v".repeat(64);
async function request(path: string, init: RequestInit = {}) {
	const ctx = createExecutionContext();
	const req = new Request(origin + path, init) as Parameters<typeof worker.fetch>[0];
	const r = await worker.fetch(req, { ...env, PUBLIC_URL: origin } as unknown as Env, ctx);
	await waitOnExecutionContext(ctx);
	return r;
}
const post = (path: string, body: object, cookie = "", method = "POST") =>
	request(path, {
		method,
		headers: { origin, cookie, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
const cookie = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];
async function ok<T>(r: Response) {
	const text = await r.text();
	expect(r.ok, text).toBe(true);
	return JSON.parse(text) as T;
}
async function client() {
	const owner = cookie(await post("/api/auth/setup", { token: env.SETUP_TOKEN }));
	const { client_id } = await ok<{ client_id: string }>(
		await post("/register", {
			client_name: "Example client",
			redirect_uris: [redirect_uri],
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
			token_endpoint_auth_method: "none",
		}),
	);
	const query = {
		client_id,
		redirect_uri,
		scope: "offline_access",
		response_type: "code",
		state: "test",
		code_challenge_method: "S256",
		code_challenge: b64url(await sha256(code_verifier)),
		resource: `${origin}/mcp`,
	};
	const consent = (patch: Record<string, string> = {}) =>
		request(`/api/oauth/request?${new URLSearchParams({ ...query, ...patch })}`, { headers: { cookie: owner } });
	const r = await consent();
	const details = await ok<ConsentRequest>(r);
	expect(details).toMatchObject({ clientName: "Example client", redirectHost: "client.example" });
	const bound = `${owner}; ${cookie(r)}`;
	const decide = (approve: boolean, cookies = bound) =>
		post(
			"/api/oauth/decision",
			{ handle: details.handle, approve, canPublish: true, canShare: false, canDelete: false },
			cookies,
		);
	const token = (fields: Record<string, string>) =>
		request("/token", { method: "POST", body: new URLSearchParams({ client_id, ...fields }) });
	return { owner, consent, decide, token };
}
it("advertises the protected resource, CIMD, DCR, refresh and S256 only", async () => {
	const res = await request("/mcp");
	expect(res.status).toBe(401);
	const metadata = res.headers.get("www-authenticate")!.match(/resource_metadata="([^"]+)"/)![1];
	expect(await (await request(new URL(metadata).pathname)).json()).toMatchObject({
		resource: `${origin}/mcp`,
		authorization_servers: [origin],
	});
	expect(await (await request("/.well-known/oauth-authorization-server")).json()).toMatchObject({
		scopes_supported: ["offline_access"],
		code_challenge_methods_supported: ["S256"],
		client_id_metadata_document_supported: true,
		registration_endpoint: `${origin}/register`,
		grant_types_supported: expect.arrayContaining(["refresh_token"]),
	});
});
it("refuses wrong redirects, plain PKCE, stolen handles and denied consent", async () => {
	const { consent, owner, decide } = await client();
	expect((await consent({ redirect_uri: "https://other.example" })).status).toBe(400);
	expect((await consent({ code_challenge_method: "plain" })).status).toBe(400);
	expect((await decide(true, owner)).status).toBe(400);
	const { redirect } = await ok<{ redirect: string }>(await decide(false));
	expect(new URL(redirect).searchParams.get("error")).toBe("access_denied");
	expect((await decide(true)).status).toBe(400);
	expect(await (await request("/api/connections", { headers: { cookie: owner } })).json()).toEqual([]);
});

type Tool = { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean } };
type Reply = { tools: Tool[]; isError: boolean; structuredContent: Record<string, unknown>; instructions: string };
it("exchanges PKCE, refreshes, uses tools and applies permission changes and disconnect immediately", async () => {
	const { owner, decide, token } = await client();
	const { redirect } = await ok<{ redirect: string }>(await decide(true));
	const code = new URL(redirect).searchParams.get("code")!;
	const tokens = await ok<{ refresh_token: string }>(
		await token({ grant_type: "authorization_code", code, redirect_uri, code_verifier }),
	);
	expect(tokens.refresh_token).toBeTruthy();
	const { access_token, refresh_token } = await ok<{ access_token: string; refresh_token: string }>(
		await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }),
	);
	const rpc = (method: string, params: object = {}) =>
		request("/mcp", {
			method: "POST",
			headers: {
				authorization: `Bearer ${access_token}`,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				"mcp-protocol-version": "2025-06-18",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
		});
	async function invoke(method: string, params?: object) {
		const r = await rpc(method, params);
		const raw = await r.text();
		expect(r.status, raw).toBe(200);
		const message = JSON.parse(raw.match(/^data: (.*)$/m)?.[1] ?? raw);
		expect(message.error).toBeUndefined();
		return message.result as Reply;
	}
	const call = (name: string, args: object) => invoke("tools/call", { name, arguments: args });
	expect(
		(
			await invoke("initialize", {
				protocolVersion: "2025-06-18",
				clientInfo: { name: "test", version: "1" },
				capabilities: {},
			})
		).instructions,
	).toContain("Never share");
	const { tools } = await invoke("tools/list");
	expect(tools.map((t) => t.name).sort()).toEqual([
		"add_comment",
		"create_upload_link",
		"delete_page",
		"edit_page",
		"get_design_guide",
		"get_page",
		"list_comments",
		"publish_file",
		"read_page",
		"resolve_comment",
		"restore_version",
		"search_pages",
		"share_page",
		"update_page",
		"update_share",
	]);
	expect(tools.find((t) => t.name === "publish_file")).toMatchObject({
		_meta: { "openai/fileParams": ["file"] },
		inputSchema: { properties: { file: { required: ["download_url", "file_id"] } } },
	});
	for (const t of tools)
		expect(t.annotations).toEqual({
			readOnlyHint: expect.any(Boolean),
			destructiveHint: expect.any(Boolean),
			openWorldHint: expect.any(Boolean),
		});
	const page = { page_id: `${origin}/abcdefghij` };
	expect((await call("read_page", { ...page, format: "markdown", limit: 5 })).structuredContent).toMatchObject({
		text: "hello",
		total_length: 11,
		next_offset: 5,
	});
	expect((await call("read_page", { ...page, format: "markdown", offset: 5 })).structuredContent).toMatchObject({
		text: " world",
		next_offset: null,
	});
	await env.FILES.put("test", `${"x".repeat(400000)}end`);
	expect((await call("read_page", { ...page, format: "html", offset: 400000 })).structuredContent).toMatchObject({
		text: "end",
		total_length: 400003,
		next_offset: null,
	});
	expect((await call("create_upload_link", {})).structuredContent).toMatchObject({
		curl: expect.stringContaining("/u/example"),
		powershell: expect.stringContaining("/u/example"),
	});
	expect((await call("share_page", page)).structuredContent.status).toBe(403);
	expect((await call("delete_page", page)).structuredContent.status).toBe(403);
	const [connection] = await ok<Connection[]>(await request("/api/connections", { headers: { cookie: owner } }));
	expect(connection.lastUsedAt).toBeTruthy();
	const path = `/api/connections/${connection.id}`;
	const [changed] = await ok<Connection[]>(
		await post(path, { canPublish: false, canDelete: true, canShare: true }, owner, "PATCH"),
	);
	expect(changed.lastUsedAt).toBe(connection.lastUsedAt);
	expect((await call("create_upload_link", {})).structuredContent.status).toBe(403);
	expect((await call("delete_page", page)).isError).toBeFalsy();
	const blocked = await call("share_page", page);
	expect(blocked.isError).toBe(true);
	expect(blocked.structuredContent).toMatchObject({
		error: expect.stringContaining("Show"),
		findings: [{ kind: "email" }],
	});
	expect((await call("share_page", { ...page, accept_findings: true })).structuredContent.pageId).toBe("abcdefghij");
	expect(
		(await call("update_share", { share_id: `${origin}/s/abcdefghijkl`, on: false })).structuredContent,
	).toMatchObject({ id: "abcdefghijkl", state: "off" });
	expect(await ok(await post(path, {}, owner, "DELETE"))).toEqual([]);
	expect((await rpc("tools/list")).status).toBe(401);
	expect((await token({ grant_type: "refresh_token", refresh_token })).ok).toBe(false);
});
