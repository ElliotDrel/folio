import type { Ctx } from "../ctx.ts";
import { b64url, HttpError, randomBytes, safeEqual } from "../lib/util.ts";
import { sign } from "./access.ts";
import { viewUrl } from "./content.ts";
import { getVersion } from "./pages.ts";

/** One picture shows the page on a desktop and on a phone. */
const WIDTHS = [1280, 390];
const HEIGHT = 844;
const GAP = 20;
const WIDTH = WIDTHS[0] + GAP + WIDTHS[1];

/** The browser is not signed in, so it opens this short-lived address instead of the owner's viewer. */
async function sheetUrl(c: Ctx, pageId: string, n: number, screen: number) {
	const payload = [pageId, n, screen, Date.now() + 120000].join(".");
	return `${c.publicUrl}/look/${payload}.${await sign(c, `look|${payload}`)}`;
}
export async function serveSheet(c: Ctx, token: string): Promise<Response> {
	const [id, n, screen, expires, mac, ...rest] = token.split(".");
	const payload = [id, n, screen, expires].join(".");
	if (
		rest.length ||
		!mac ||
		!(Number(expires) > Date.now()) ||
		!(await safeEqual(mac, await sign(c, `look|${payload}`)))
	)
		throw new HttpError(404, "This address has expired.");
	const v = await getVersion(c, id, Number(n));
	if (!v) throw new HttpError(404, "Page or version not found.");
	const src = await viewUrl(c, id, v.n, v.entry);
	const nonce = b64url(randomBytes(16));
	const frames = WIDTHS.map(
		(width) =>
			`<iframe src="${src}" width="${width}" height="${HEIGHT}" sandbox="allow-scripts allow-popups allow-forms allow-modals" referrerpolicy="no-referrer"></iframe>`,
	).join("");
	return new Response(
		`<!doctype html><meta charset="utf-8"><title>Folio</title><style nonce="${nonce}">:root{color-scheme:dark}body{margin:0;display:flex;gap:${GAP}px;background:#777}iframe{flex:none;border:0}</style>${frames}<script nonce="${nonce}">addEventListener("message",e=>{if(e.data?.folio==="ready")e.source.postMessage({folio:"restore-scroll",y:${(Number(screen) - 1) * (HEIGHT - 60)}},"*")})</script>`,
		{
			headers: {
				"Content-Type": "text/html; charset=utf-8",
				"Cache-Control": "no-store",
				"Content-Security-Policy": `default-src 'none'; frame-src ${c.contentUrl}; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
			},
		},
	);
}

/** A JPEG of one screenful of a page, or null when the free browser allowance is used up. */
export async function lookAt(c: Ctx, pageId: string, n: number, screen: number): Promise<Uint8Array | null> {
	const key = `previews/${pageId}/${n}-screen-${screen}.jpg`;
	const saved = await c.files.get(key);
	if (saved) return saved.bytes();
	const take = async () =>
		c.env.BROWSER.quickAction("screenshot", {
			url: await sheetUrl(c, pageId, n, screen),
			viewport: { width: WIDTH, height: HEIGHT },
			gotoOptions: { waitUntil: "load", timeout: 8000 },
			bestAttempt: true,
			// Let opening animations finish, and the page reach its scroll position.
			waitForTimeout: 2000,
			screenshotOptions: { type: "jpeg", quality: 80 },
		});
	let response = await take();
	if (response.status === 429) {
		// The free plan allows one browser request every 10 seconds, and publishing just used one.
		await response.body?.cancel();
		await scheduler.wait(10500);
		response = await take();
	}
	if (!response.ok) {
		await response.body?.cancel();
		return null;
	}
	const bytes = await response.bytes();
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	await c.files.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
	return bytes;
}
