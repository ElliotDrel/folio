import type { Ctx } from "../ctx.ts";
import { contentType, escapeHTML, extOf, safeEqual } from "../lib/util.ts";
import { sign, validGrant } from "./access.ts";
import type { StoredFile } from "./pages.ts";

export const CDN_HOSTS = [
	"cdn.jsdelivr.net",
	"unpkg.com",
	"cdnjs.cloudflare.com",
	"esm.sh",
	"cdn.tailwindcss.com",
	"fonts.googleapis.com",
	"fonts.gstatic.com",
];
export const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export async function viewUrl(c: Ctx, pageId: string, n: number, entry: string): Promise<string> {
	const expires = (Math.floor(Date.now() / 3600000) + 13) * 3600000;
	const payload = [pageId, n, expires].join(".");
	return `${c.contentUrl}/p/${payload}.${await sign(c, `view|${payload}`)}/${encodePath(entry)}`;
}

function headers(c: Ctx, pdf = false) {
	const sources = [c.contentUrl, ...CDN_HOSTS.map((host) => `https://${host}`)].join(" ");
	const sandbox =
		"sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-downloads; ";
	return new Headers({
		"Content-Security-Policy": `${pdf ? "" : sandbox}default-src 'none'; base-uri 'none'; frame-ancestors ${c.publicUrl}; script-src 'unsafe-inline' 'unsafe-eval' blob: ${sources}; worker-src blob:; style-src 'unsafe-inline' ${sources}; font-src data: ${sources}; img-src https: data: blob: ${c.contentUrl}; media-src https: data: blob: ${c.contentUrl}; connect-src ${sources}; form-action 'none'`,
		"Referrer-Policy": "no-referrer",
		"X-Content-Type-Options": "nosniff",
		"Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
		"Access-Control-Allow-Origin": "*",
		"X-Robots-Tag": "noindex, indexifembedded",
		"Cache-Control": "private, no-cache, must-revalidate, no-transform",
	});
}

interface Manifest {
	entry: string;
	files: string;
}
async function resolve(c: Ctx, kind: string, token: string, n: string) {
	if (kind === "p") {
		const [id, version, exp, mac, ...rest] = token.split(".");
		if (
			rest.length ||
			!mac ||
			!(Number(exp) > Date.now()) ||
			!(await safeEqual(mac, await sign(c, [`view|${id}`, version, exp].join("."))))
		)
			return null;
		return c.db
			.prepare(
				"SELECT entry,files FROM versions JOIN pages ON pages.id=page_id WHERE page_id=? AND n=? AND deleted_at IS NULL",
			)
			.bind(id, Number(version))
			.first<Manifest>();
	}
	if (!/^[1-9]\d{0,9}$/.test(n)) return null;
	const row = await c.db
		.prepare(`SELECT s.id,s.password_hash,s.version,v.entry,v.files FROM shares s
 JOIN pages p ON p.id=s.page_id JOIN versions v ON v.page_id=p.id AND v.n=s.version
 WHERE s.id=? AND s.version=? AND p.deleted_at IS NULL AND s.off_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>?)`)
		.bind(kind === "s" ? token : token.split(".")[0], Number(n), Date.now())
		.first<Manifest & { id: string; version: number; password_hash: string }>();
	if (!row) return null;
	if (kind === "s") return row.password_hash ? null : row;
	return (await validGrant(c, row, token)) ? row : null;
}

function markdown(text: string) {
	const body = escapeHTML(text)
		.replace(/^(#{1,6}) (.+)$/gm, (_, marks, line) => `<h${marks.length}>${line}</h${marks.length}>`)
		.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
	return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{color-scheme:dark light;background:light-dark(#fcfaf6,#120f0c);color:light-dark(#0e0b08,#f1eee9)}body{font:17px/1.6 system-ui;max-width:70ch;margin:auto;padding:1rem;white-space:pre-wrap;overflow-wrap:anywhere}h1,h2,h3{margin-bottom:0}</style><body>${body}`;
}

export async function serveContentHost(c: Ctx): Promise<Response> {
	const error = (status = 404) => new Response(null, { status, headers: headers(c) });
	try {
		const [, kind, token, ...parts] = c.url.pathname.split("/");
		if (!["GET", "HEAD"].includes(c.req.method) || !["p", "s", "g"].includes(kind) || !token || token.length > 200)
			return error();
		const version = await resolve(c, kind, token, kind === "p" ? "" : (parts.shift() ?? ""));
		if (!version || !parts.length) return error();
		const path = decodeURIComponent(parts.join("/"));
		const file = (JSON.parse(version.files) as StoredFile[]).find((f) => f.name === path);
		if (!file) return error();
		const h = headers(c, extOf(path) === ".pdf");
		const md = path === version.entry && extOf(path) === ".md";
		const html = path === version.entry && (md || contentType(path).startsWith("text/html"));
		h.set("Content-Type", md ? "text/html; charset=utf-8" : contentType(path));
		const head = c.req.method === "HEAD";
		const range = !html && !head && c.req.headers.get("Range");
		let slice: { offset: number; length: number } | undefined;
		if (range) {
			const match = /^bytes=(\d*)-(\d*)$/.exec(range);
			const offset = match?.[1] ? Number(match[1]) : Math.max(0, file.size - Number(match?.[2]));
			const end = match?.[1] && match[2] ? Math.min(file.size - 1, Number(match[2])) : file.size - 1;
			if (!match || !(offset <= end)) {
				h.set("Content-Range", `bytes */${file.size}`);
				return new Response(null, { status: 416, headers: h });
			}
			slice = { offset, length: end - offset + 1 };
		}
		const obj = head ? await c.files.head(file.key) : await c.files.get(file.key, { range: slice });
		if (!obj) return error();
		const tag = html ? `W/"folio1-${obj.etag}"` : obj.httpEtag;
		h.set("ETag", tag);
		h.set("Accept-Ranges", html ? "none" : "bytes");
		if (
			c.req.headers
				.get("If-None-Match")
				?.split(",")
				.some((value) => value.trim() === tag || value.trim() === "*")
		) {
			if ("body" in obj) await (obj as R2ObjectBody).body.cancel();
			return new Response(null, { status: 304, headers: h });
		}
		if (!html) h.set("Content-Length", String(slice?.length ?? obj.size));
		if (head) return new Response(null, { headers: h });
		const data = obj as R2ObjectBody;
		if (slice) h.set("Content-Range", `bytes ${slice.offset}-${slice.offset + slice.length - 1}/${obj.size}`);
		const response = new Response(md ? markdown(await data.text()) : data.body, {
			status: slice ? 206 : 200,
			headers: h,
		});
		if (!html) return response;
		return new HTMLRewriter()
			.onDocument({
				end(end) {
					end.append('<script src="/_folio/bridge.js"></script>', { html: true });
				},
			})
			.transform(response);
	} catch (e) {
		return error(e instanceof URIError ? 404 : 500);
	}
}
