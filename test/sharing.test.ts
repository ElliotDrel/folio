import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { newCtx, OWNER } from "../worker/ctx.ts";
import { contentType, hashSecret } from "../worker/lib/util.ts";
import { matchRoute } from "../worker/router.ts";
import { publicRoutes } from "../worker/routes/public.ts";
import { inspectVersion, staticWarnings } from "../worker/services/checks.ts";
import { serveContentHost, viewUrl } from "../worker/services/content.ts";
import { scanText } from "../worker/services/scan.ts";
import { updateSettings } from "../worker/services/settings.ts";
import { createShare, listShares, ShareBlockedError, updateShare } from "../worker/services/shares.ts";

const page = "aaaaaaaaaa";
const png = Uint8Array.from(
	atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="),
	(ch) => ch.charCodeAt(0),
);
const browser = vi.fn(async (_action: string, _options: unknown) => new Response(null, { status: 429 }));
function context(path = "/", init: RequestInit = {}) {
	const c = newCtx(new Request(new URL(path, env.PUBLIC_URL), init), env, createExecutionContext());
	c.env = {
		...c.env,
		BROWSER: { quickAction: browser } as unknown as BrowserRun,
		ASSETS: { fetch: async () => new Response(png) } as unknown as Fetcher,
	};
	return c;
}
const app = async (path: string, init: RequestInit = {}) => {
	const c = context(path, init);
	const match = matchRoute(publicRoutes, c.req.method, c.url.pathname);
	if (!match) throw new Error("Missing route");
	return match.route.handler(c, match.params);
};
const content = async (path: string, init: RequestInit = {}) => {
	const response = await serveContentHost(context(new URL(path, env.CONTENT_URL).href, init));
	const csp = response.headers.get("Content-Security-Policy");
	expect(csp).toContain(`frame-ancestors ${env.PUBLIC_URL}`);
	expect(csp).toContain("form-action 'none'");
	expect(csp).not.toContain("allow-same-origin");
	expect(csp?.includes("sandbox")).toBe(!(path.endsWith(".pdf") && response.ok));
	expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
	expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
	expect(response.headers.get("Permissions-Policy")).toContain("payment=()");
	expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
	expect(response.headers.get("X-Robots-Tag")).toBe("noindex, indexifembedded");
	expect(response.headers.get("Cache-Control")).toContain("no-cache");
	return response;
};
async function version(id: string, n: number, entry = "index.html", body = `<p>Version ${n}</p>`) {
	const files = [];
	for (const [name, data] of [
		[entry, body],
		["data.txt", "abcdef"],
		["sample.pdf", "pdf"],
	]) {
		const key = ["files", id, n, name].join("/");
		await env.FILES.put(key, data);
		files.push({ name, key, size: data.length, type: contentType(name), sha256: "fake" });
	}
	await env.DB.prepare(
		"INSERT INTO versions(page_id,n,entry,files,hash,markdown,created_at) VALUES(?,?,?,?,'fake',?,1)",
	)
		.bind(id, n, entry, JSON.stringify(files), `Private text ${n}`)
		.run();
}
beforeEach(async () => {
	browser.mockClear();
	await env.DB.exec("DELETE FROM pages; DELETE FROM failures; DELETE FROM kv WHERE k='settings';");
	await env.DB.prepare(
		"INSERT INTO pages(id,title,latest,created_at,updated_at) VALUES(?,'Private title',2,1,1),('bbbbbbbbbb','Elsewhere',1,1,1)",
	)
		.bind(page)
		.run();
	await version(page, 1);
	await version(page, 2);
	await version("bbbbbbbbbb", 1, "other.html", "unrelated");
});
it("pins both page and version, rechecks conditional reads and moves explicitly", async () => {
	const c = context();
	const s = await createShare(c, OWNER, page, { version: 1 });
	const base = `${s.url}/1/`;
	expect(s.id).toMatch(/^[a-z2-7]{12}$/);
	expect((await content(`${base}other.html`)).status).toBe(404);
	expect((await content(`${s.url}/2/index.html`)).status).toBe(404);
	const result = await content(`${base}index.html`);
	expect(await result.text()).toBe('<p>Version 1</p><script src="/_folio/bridge.js"></script>');
	expect(await (await env.FILES.get(`files/${page}/1/index.html`))?.text()).toBe("<p>Version 1</p>");
	const headers = { "If-None-Match": result.headers.get("etag") ?? "" };
	expect((await content(`${base}index.html`, { headers })).status).toBe(304);
	await updateShare(c, OWNER, s.id, { version: "latest" });
	expect((await content(`${base}index.html`, { headers })).status).toBe(404);
	expect(await (await app(`${s.url}/md`)).text()).toContain("Private text 2");
	await updateShare(c, OWNER, s.id, { on: false });
	expect((await content(`${s.url}/2/index.html`)).status).toBe(404);
});
it("serves only signed owner files with byte ranges, ETag, HEAD and PDF restrictions", async () => {
	const url = await viewUrl(context(), page, 1, "data.txt");
	for (const path of [
		"/",
		url.replace(".1.", ".2."),
		url.replace(page, "bbbbbbbbbb"),
		url.replace("/data", "x/data"),
		"/p/bad/data.txt",
	]) {
		expect((await content(path)).status).toBe(404);
	}
	const part = await content(url, { headers: { Range: "bytes=1-3" } });
	expect(part.status).toBe(206);
	expect(part.headers.get("Content-Range")).toBe("bytes 1-3/6");
	expect(await part.text()).toBe("bcd");
	expect((await content(url, { headers: { Range: "bytes=8-" } })).status).toBe(416);
	expect((await content(url, { method: "HEAD" })).body).toBeNull();
	expect(await (await content(url.replace("data.txt", "sample.pdf"))).bytes()).toEqual(new TextEncoder().encode("pdf"));
});
it("protects error pages, removes off, expired, hidden and trashed links from search", async () => {
	const c = context();
	await expect(createShare(c, OWNER, page, { expiresAt: 1 })).rejects.toMatchObject({ status: 400 });
	const s = await createShare(c, OWNER, page, {});
	const listed = async () => (await (await app("/sitemap.xml")).text()).includes(s.url);
	expect(await listed()).toBe(true);
	const shell = await app(s.url);
	expect(shell.headers.get("X-Robots-Tag")).toBe("all");
	expect(shell.headers.get("Content-Security-Policy")).toContain(`frame-src ${env.CONTENT_URL}`);
	expect(shell.headers.get("Cache-Control")).toBe("no-store");
	await updateShare(c, OWNER, s.id, { google: false });
	expect(await listed()).toBe(false);
	expect((await app(s.url)).headers.get("X-Robots-Tag")).toBe("noindex");
	await updateShare(c, OWNER, s.id, { google: true, on: false });
	for (const query of ["", "UPDATE shares SET off_at=NULL,expires_at=1", "UPDATE shares SET expires_at=NULL;"]) {
		if (query) await env.DB.prepare(query).run();
		if (query.endsWith(";")) await env.DB.prepare("UPDATE pages SET deleted_at=1").run();
		expect(await listed()).toBe(false);
		for (const path of [s.url, `${s.url}/md`, `${s.url}/preview.png`, "/s/missing"]) {
			const res = await app(path);
			expect(res.status).toBe(path === "/s/missing" ? 404 : 410);
			expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
			expect(await res.text()).not.toContain("Private");
		}
	}
});
it("unlocks one password link and invalidates grants on rotation", async () => {
	const c = context();
	const s = await createShare(c, OWNER, page, { password: "testing", google: true });
	expect(s.google).toBe(false);
	expect(await (await app("/sitemap.xml")).text()).not.toContain(s.url);
	for (const path of [s.url, `${s.url}/md`]) {
		const res = await app(path);
		expect(res.status).toBe(401);
		expect(await res.text()).not.toContain("Private");
	}
	expect((await content(`${s.url}/2/index.html`)).status).toBe(404);
	const res = await app(s.url, { method: "POST", body: "password=testing" });
	expect(res.status).toBe(303);
	const cookie = res.headers.get("Set-Cookie") ?? "";
	expect(cookie).toContain(`Path=/s/${s.id}`);
	expect(cookie).toContain("HttpOnly; Secure; SameSite=Lax");
	const headers = { Cookie: cookie.split(";")[0] };
	expect((await app(`${s.url}/md`, { headers })).status).toBe(200);
	expect((await app(`${s.url}/preview.png`, { headers })).status).toBe(404);
	const grant = headers.Cookie.split("=")[1];
	const path = `/g/${grant}/2/data.txt`;
	expect(await (await content(path)).text()).toBe("abcdef");
	expect((await content(path.replace(grant, `${grant}x`))).status).toBe(404);
	await updateShare(c, OWNER, s.id, { password: "changed" });
	expect((await content(path)).status).toBe(404);
	expect((await app(s.url, { headers })).status).toBe(401);
	expect((await updateShare(c, OWNER, s.id, { password: null })).google).toBe(false);
});
it("limits password failures and repeated missing links", async () => {
	const s = await createShare(context(), OWNER, page, { password: "testing" });
	for (let i = 0; i < 5; i++) expect((await app(s.url, { method: "POST", body: "password=wrong" })).status).toBe(401);
	expect((await app(s.url, { method: "POST", body: "password=testing" })).status).toBe(429);
	for (let i = 1; i <= 94; i++) {
		const res = await app(s.url, {
			method: "POST",
			headers: { "CF-Connecting-IP": `192.0.2.${i}` },
			body: "password=wrong",
		});
		expect(res.status).toBe(401);
	}
	expect(
		(await app(s.url, { method: "POST", headers: { "CF-Connecting-IP": "198.51.100.1" }, body: "password=testing" }))
			.status,
	).toBe(429);
	for (let i = 0; i < 30; i++) await app(`/s/unknown${i}`);
	expect((await app("/s/unknown")).status).toBe(429);
});
it("counts concurrent opens once, excludes bots and owner and never stores raw addresses", async () => {
	const c = context();
	const s = await createShare(c, OWNER, page, {});
	const view = (ip = "192.0.2.1", ua = "Mozilla", origin = c.publicUrl, cookie = "") =>
		app(`${s.url}/view`, {
			method: "POST",
			headers: { "CF-Connecting-IP": ip, "User-Agent": ua, Origin: origin, Cookie: cookie },
		});
	expect((await view("a", "Mozilla", "https://example.com")).status).toBe(403);
	await view("b", "Slackbot");
	await env.DB.prepare("INSERT INTO sessions(hash,expires_at) VALUES(?,?)")
		.bind(await hashSecret("owner-session"), Date.now() + 60000)
		.run();
	await view("c", "Mozilla", c.publicUrl, "folio_session=owner-session");
	await Promise.all([view(), view(), view()]);
	expect((await listShares(c, page))[0]).toMatchObject({ views: 1, visitors: 1 });
	expect(await env.DB.prepare("SELECT visitor FROM share_visitors").first("visitor")).not.toContain("192.0.2.1");
	await env.DB.prepare("UPDATE share_visitors SET last_at=last_at-1800000").run();
	await view();
	await view("192.0.2.2");
	expect((await listShares(c, page))[0]).toMatchObject({ views: 3, visitors: 2 });
});
it("scans on create and move and honors defaults", async () => {
	const c = context();
	await version(page, 3, "read.md", "# Test\n<em>person@invalid.test</em>");
	await updateSettings(c, { shareGoogle: false, shareExpiresDays: 2 });
	const s = await createShare(c, OWNER, page, {});
	expect(s.google).toBe(false);
	expect(s.expiresAt).toBeGreaterThan(Date.now());
	await expect(createShare(c, OWNER, page, { version: 3 })).rejects.toBeInstanceOf(ShareBlockedError);
	await expect(updateShare(c, OWNER, s.id, { version: 3 })).rejects.toBeInstanceOf(ShareBlockedError);
	await updateShare(c, OWNER, s.id, { version: 3, acceptFindings: true });
	expect(await (await content(`${s.url}/3/read.md`)).text()).toContain("&lt;em&gt;");
});
it("masks secrets and ignores examples, minified scripts and data URLs", () => {
	const fake = ["gh", "p_", "fake".repeat(9)].join("");
	const text = [
		fake,
		"secret = abcdefgHIJK123456",
		"-----BEGIN " + "RSA PRIVATE KEY-----",
		"dev@invalid.test",
		"(202) 555-0134",
		"/home/demo",
		"/Users/demo",
		["C:", "Users", "demo"].join("/"),
		"10.2.3.4",
		"100.64.0.1",
		"demo.ts.net",
	].join("\n");
	const hits = scanText("test.txt", text);
	expect(hits).toHaveLength(11);
	expect(JSON.stringify(hits)).not.toContain(fake);
	expect(scanText("test.txt", text.repeat(20))).toHaveLength(50);
	expect(scanText("test.min.js", text).every((f) => f.kind === "secret")).toBe(true);
	expect(scanText("test.min.js", "call(4165550123,'a@b.co')")).toEqual([]);
	expect(
		scanText("test.html", `name@example.com data:image/png;base64,${fake} <script integrity="sha256-${fake}">`),
	).toEqual([]);
	expect(scanText("test.txt", "a".repeat(2 << 20))).toEqual([]);
});
it("checks phone layout and skips browser quota failures", async () => {
	expect(
		(
			await staticWarnings(
				'<style>p{font-size:9px}</style><p style="width:500px"><script src="https://invalid.test/x"></script>',
			)
		)
			.map((w) => w.kind)
			.sort(),
	).toEqual(["blocked-content", "missing-viewport", "phone-overflow", "small-text"]);
	expect(await staticWarnings('<meta name="viewport"><script src="https://esm.sh/x"></script>')).toEqual([]);
	browser.mockResolvedValueOnce(new Response('<html data-folio-check="1:1">'));
	await inspectVersion(context(), page, 1);
	expect(browser).toHaveBeenCalledWith("content", expect.objectContaining({ viewport: { width: 390, height: 844 } }));
	expect(
		await env.DB.prepare("SELECT warnings FROM versions WHERE page_id=? AND n=1").bind(page).first("warnings"),
	).toContain("phone-overflow");
	await inspectVersion(context(), page, 1);
});
it("uses a fallback until a shared preview exists, then reuses the stored capture", async () => {
	const c = context();
	const pending: Promise<unknown>[] = [];
	c.waitUntil = (p) => pending.push(p);
	const share = await createShare(c, OWNER, page, {});
	await Promise.all(pending);
	const path = `${share.url}/preview.png?v=2`;
	const fallback = await (await app(path)).bytes();
	expect(new DataView(fallback.buffer).getUint32(0)).toBe(0x89504e47);
	const mockPng = fallback.slice();
	const header = new DataView(mockPng.buffer);
	header.setUint32(16, 1200);
	header.setUint32(20, 630);
	browser.mockResolvedValueOnce(
		Response.json({ success: true, result: { content: "", screenshot: btoa(String.fromCharCode(...mockPng)) } }),
	);
	await inspectVersion(c, page, 2);
	expect(await (await app(path)).bytes()).toEqual(mockPng);
	expect((await app(`${share.url}/preview.png?v=1`)).status).toBe(404);
	await env.FILES.delete(`previews/${page}/2.png`);
	browser.mockClear();
	for (let i = 0; i < 5; i++) await app(path);
	expect(browser.mock.calls.length).toBeLessThanOrEqual(3);
	await env.FILES.put(`previews/${page}/2.png`, mockPng);
	browser.mockClear();
	await inspectVersion(c, page, 2);
	expect(browser).not.toHaveBeenCalled();
});
