import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { type Ctx, newCtx } from "./ctx.ts";
import { HttpError, json, jsonError, notFound } from "./lib/util.ts";
import { serveMcp } from "./mcp/server.ts";
import { matchRoute } from "./router.ts";
import { authRoutes } from "./routes/auth.ts";
import { pageRoutes } from "./routes/pages.ts";
import { publicRoutes } from "./routes/public.ts";
import { shareRoutes } from "./routes/shares.ts";
import { hasSession } from "./services/auth.ts";
import { serveContentHost } from "./services/content.ts";
import { purgeTrash } from "./services/pages.ts";
import { ShareBlockedError } from "./services/shares.ts";

export { LiveRoom } from "./services/live.ts";

// Public routes come first: /s/{id}/md would otherwise match the owner's /{id}/{version}/md.
const routes = [...publicRoutes, ...pageRoutes, ...shareRoutes, ...authRoutes];
const ownerFile = /^\/[a-z2-7]{10}(?:\/v[1-9]\d*)?\/(?:raw|md)$/;
const shell = /^\/(?:settings|login|setup|authorize|[a-z2-7]{10}(?:\/(?:compare|v[1-9]\d*))?)?$/;

async function app(c: Ctx) {
	const path = c.url.pathname;
	const read = c.req.method === "GET" || c.req.method === "HEAD";
	const match = matchRoute(routes, c.req.method, path);
	if (match) {
		const { route, params } = match;
		if (route.guard === "session" && !(await hasSession(c))) {
			// Someone who opens a page file in a browser signs in first. Programs still get the 401.
			if (read && ownerFile.test(path) && c.req.headers.get("Accept")?.includes("text/html"))
				return new Response(null, {
					status: 302,
					headers: {
						Location: `/login?next=${encodeURIComponent(path + c.url.search)}`,
						"Cache-Control": "no-store",
						Vary: "Accept",
					},
				});
			return jsonError(401, "Sign in to Folio.");
		}
		if (
			(route.guard === "session" || path.startsWith("/api/auth/")) &&
			(!read || path === "/api/live") &&
			c.req.headers.get("Origin") !== c.publicUrl
		)
			return jsonError(403, "Request must come from Folio.");
		return route.handler(c, params);
	}
	if (read && shell.test(path))
		return c.env.ASSETS.fetch(new Request(`${c.publicUrl}/index.html`, { method: c.req.method }));
	return notFound();
}
function provider(origin: string) {
	return new OAuthProvider<Env>({
		apiRoute: "/mcp",
		apiHandler: {
			async fetch(req, env, exec) {
				if (new URL(req.url).pathname !== "/mcp") return notFound();
				const props = exec.props as { connectionId?: string };
				if (!props?.connectionId) return jsonError(401, "Reconnect to Folio.");
				return serveMcp(newCtx(req, env, exec), props.connectionId);
			},
		},
		defaultHandler: {
			async fetch(req, env, exec) {
				return app(newCtx(req, env, exec));
			},
		},
		authorizeEndpoint: "/authorize",
		tokenEndpoint: "/token",
		clientRegistrationEndpoint: "/register",
		clientIdMetadataDocumentEnabled: true,
		scopesSupported: ["offline_access"],
		resourceMetadata: {
			resource: `${origin}/mcp`,
			authorization_servers: [origin],
			resource_name: "Folio",
			scopes_supported: ["offline_access"],
		},
	});
}
function secure(c: Ctx, response: Response) {
	const out = new Response(response.body, response);
	const h = out.headers;
	if (!h.has("Content-Security-Policy"))
		h.set(
			"Content-Security-Policy",
			`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-src ${c.contentUrl}; connect-src 'self' ${c.publicUrl.replace(/^http/, "ws")}; img-src 'self' data: ${c.contentUrl}; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'`,
		);
	h.set("X-Content-Type-Options", "nosniff");
	if (!h.has("Referrer-Policy")) h.set("Referrer-Policy", "same-origin");
	if (c.url.protocol === "https:") h.set("Strict-Transport-Security", "max-age=31536000");
	if (!h.has("X-Robots-Tag")) h.set("X-Robots-Tag", "noindex");
	if (out.status === 401 && c.url.pathname === "/mcp" && !h.get("WWW-Authenticate")?.includes("resource_metadata"))
		h.set("WWW-Authenticate", `Bearer resource_metadata="${c.publicUrl}/.well-known/oauth-protected-resource/mcp"`);
	return out;
}
function failure(e: unknown) {
	if (e instanceof ShareBlockedError) return json(409, { error: e.message, findings: e.findings });
	if (e instanceof HttpError) return jsonError(e.status, e.message);
	console.error("Unexpected Folio request failure");
	return jsonError(500, "Internal error.");
}
export default {
	async fetch(req, env, exec) {
		const c = newCtx(req, env, exec);
		const host = req.headers.get("Host");
		if (host !== null && host.toLowerCase() !== c.url.host) return notFound();
		if (c.url.origin === c.contentUrl) return serveContentHost(c).catch(failure);
		if (c.url.origin !== c.publicUrl) return notFound();
		try {
			return secure(c, await provider(c.publicUrl).fetch(req, env, exec));
		} catch (e) {
			return secure(c, failure(e));
		}
	},
	async scheduled(_, env, exec) {
		const c = newCtx(new Request(env.PUBLIC_URL), env, exec);
		const now = Date.now();
		const jobs = [
			() => purgeTrash(c),
			...["sessions", "challenges", "uploads"].map(
				(table) => () => c.db.prepare(`DELETE FROM ${table} WHERE expires_at<=?`).bind(now).run(),
			),
			() =>
				c.db
					.prepare("DELETE FROM failures WHERE locked_until<=? AND first_at<=?")
					.bind(now, now - 900000)
					.run(),
		];
		await Promise.all(
			jobs.map(async (job, i) => {
				try {
					await job();
				} catch {
					console.error("Cleanup failed", i);
				}
			}),
		);
	},
} satisfies ExportedHandler<Env>;
