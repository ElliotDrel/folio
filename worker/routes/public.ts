import type { Ctx } from "../ctx.ts";
import { b64url, dec, escapeHTML, randomBytes, readBody } from "../lib/util.ts";
import type { Route } from "../router.ts";
import { failed, grantFor, limited, sign, validGrant, verifyPassword } from "../services/access.ts";
import { inspectVersion } from "../services/checks.ts";
import { encodePath } from "../services/content.ts";
import { resolveShare, visibleShares } from "../services/shares.ts";
import { countView } from "../services/views.ts";
import { renderSharePage } from "../share-page.ts";

async function share(c: Ctx, id: string, action: "page" | "md" | "view" | "preview") {
	const nonce = b64url(randomBytes(16));
	const headers = new Headers({
		"Cache-Control": "no-store",
		"X-Robots-Tag": "noindex",
		"Referrer-Policy": "no-referrer",
		"Content-Type": "text/html; charset=utf-8",
		"X-Content-Type-Options": "nosniff",
		"Content-Security-Policy": `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-src ${c.contentUrl}; img-src 'self' data:; connect-src 'self'; form-action 'self'; font-src 'self'`,
	});
	const respond = (status: number, body: BodyInit | null = null) =>
		new Response(c.req.method === "HEAD" ? null : body, { status, headers });
	const address = await sign(c, `address|${c.ip}`);
	const missing = `missing:${address}`;
	if (await limited(c, missing)) return respond(429);
	const { row, reason } = await resolveShare(c, id);
	if (!row) {
		if (reason === "not-found") await failed(c, [[missing, 30]]);
		return respond(reason === "not-found" ? 404 : 410, renderSharePage({ kind: "gone", reason, nonce }));
	}
	const url = `${c.publicUrl}/s/${id}`;
	const google = !!row.google && !row.password_hash;
	// Set it, because the entry point adds noindex to responses that say nothing.
	if (google) headers.set("X-Robots-Tag", "all");
	if (action === "preview") {
		if (row.password_hash || (c.url.searchParams.has("v") && c.url.searchParams.get("v") !== String(row.version)))
			return respond(404);
		const key = `previews/${row.page_id}/${row.version}.png`;
		let file = await c.files.get(key);
		const attempts = `preview:${id}:${row.version}`;
		// iMessage asks once, often before the image exists, so make it now. Capped to protect the daily browser quota.
		if (!file && !(await limited(c, attempts))) {
			await failed(c, [[attempts, 3]]);
			await inspectVersion(c, row.page_id, row.version);
			file = await c.files.get(key);
		}
		headers.set("Content-Type", "image/png");
		headers.set("Cache-Control", "private, max-age=30, must-revalidate");
		return respond(200, file?.body ?? (await c.env.ASSETS.fetch(`${c.publicUrl}/_folio/preview.png`)).body);
	}
	let base = `s/${id}`;
	if (row.password_hash) {
		const grant = c.req.headers.get("Cookie")?.match(/(?:^|;\s*)folio_share=([^;]+)/)?.[1] ?? "";
		const unlock = (status: number, error: string | null) =>
			respond(status, renderSharePage({ kind: "unlock", shareId: id, nonce, error }));
		if (action === "page" && c.req.method === "POST") {
			const ipKey = `unlock:${address}`;
			const linkKey = `link:${id}`;
			if (await limited(c, ipKey, linkKey)) return unlock(429, "Too many attempts. Try again in 15 minutes.");
			let password = "";
			try {
				password = new URLSearchParams(dec.decode(await readBody(c.req, 8192))).get("password") ?? "";
			} catch {
				/* Count oversized forms as failures. */
			}
			if (!(await verifyPassword(password, row.password_hash))) {
				await failed(c, [
					[ipKey, 5],
					[linkKey, 20],
				]);
				return unlock(401, "Wrong password.");
			}
			headers.set("Location", url);
			headers.set(
				"Set-Cookie",
				`folio_share=${await grantFor(c, row)}; Path=/s/${id}; Max-Age=7200; HttpOnly; Secure; SameSite=Lax`,
			);
			return respond(303);
		}
		if (!(await validGrant(c, row, grant))) return unlock(401, null);
		base = `g/${grant}`;
	}
	if (action === "view") {
		if (c.req.headers.get("Origin") !== c.publicUrl) return respond(403);
		await countView(c, row);
		return respond(204);
	}
	if (c.req.method === "POST") return respond(405);
	if (action === "md") {
		headers.set("Content-Type", "text/markdown; charset=utf-8");
		return respond(200, `# ${row.title}\n${url}\n\n${row.markdown}`);
	}
	// Messages skips previews on large pages, so search engines get the opening of long ones.
	const text = row.markdown
		.slice(0, 60000)
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/!?\[([^\]\n]{0,300})\]\([^)]{0,2048}\)/g, "$1")
		.replace(/[*_`]+/g, "")
		.trim();
	const description =
		text
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && line !== row.title)
			.join(" ")
			.slice(0, 180) || row.title;
	return respond(
		200,
		renderSharePage({
			kind: "page",
			shareId: id,
			title: row.title,
			url,
			nonce,
			description,
			text,
			google,
			previewUrl: row.password_hash ? null : `${url}/preview.png?v=${row.version}`,
			contentUrl: `${c.contentUrl}/${base}/${row.version}/${encodePath(row.entry)}`,
			updatedAt: row.updated_at,
			expiresAt: row.expires_at,
		}),
	);
}
export const publicRoutes: Route[] = [
	{ method: "GET", path: "/s/{id}", guard: "public", handler: (c, p) => share(c, p.id, "page") },
	{ method: "POST", path: "/s/{id}", guard: "public", handler: (c, p) => share(c, p.id, "page") },
	{ method: "GET", path: "/s/{id}/md", guard: "public", handler: (c, p) => share(c, p.id, "md") },
	{ method: "GET", path: "/s/{id}/preview.png", guard: "public", handler: (c, p) => share(c, p.id, "preview") },
	{ method: "POST", path: "/s/{id}/view", guard: "public", handler: (c, p) => share(c, p.id, "view") },
	{
		method: "GET",
		path: "/robots.txt",
		guard: "public",
		handler: (c) =>
			new Response(`User-agent: *\nAllow: /s/\nDisallow: /api/\nSitemap: ${c.publicUrl}/sitemap.xml\n`, {
				headers: { "Content-Type": "text/plain; charset=utf-8" },
			}),
	},
	{
		method: "GET",
		path: "/sitemap.xml",
		guard: "public",
		handler: async (c) => {
			const links = (await visibleShares(c))
				.map(({ id }) => `<url><loc>${escapeHTML(`${c.publicUrl}/s/${id}`)}</loc></url>`)
				.join("");
			return new Response(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${links}</urlset>`, {
				headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" },
			});
		},
	},
];
