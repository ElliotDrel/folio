// The whole path through the real Worker, with nothing mocked but the browser service.
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type { PageDetail, PublishResult, ShareInfo } from "../shared/types.ts";
import { newCtx } from "../worker/ctx.ts";
import worker from "../worker/index.ts";
import { createUploadLink } from "../worker/services/uploads.ts";

const fakes = {
	BROWSER: { quickAction: async () => new Response(null, { status: 429 }) },
	ASSETS: { fetch: async () => new Response("<div id=root></div>", { headers: { "Content-Type": "text/html" } }) },
};
async function request(url: string, init: RequestInit = {}) {
	const exec = createExecutionContext();
	const res = await worker.fetch!(
		new Request(new URL(url, env.PUBLIC_URL), { redirect: "manual", ...init }) as Parameters<
			NonNullable<typeof worker.fetch>
		>[0],
		{ ...env, ...fakes } as unknown as Env,
		exec,
	);
	await waitOnExecutionContext(exec);
	return res;
}

it("signs in, takes an upload, updates it, shares one version and stops the link", async () => {
	const Origin = env.PUBLIC_URL;
	const setup = await request("/api/auth/setup", {
		method: "POST",
		headers: { Origin, "Content-Type": "application/json" },
		body: JSON.stringify({ token: env.SETUP_TOKEN }),
	});
	expect(setup.status).toBe(200);
	const Cookie = setup.headers.get("Set-Cookie")!.split(";")[0];
	const api = async <T>(path: string, method = "GET", body?: object) => {
		const res = await request(path, {
			method,
			headers: { Origin, Cookie, "Content-Type": "application/json" },
			body: body && JSON.stringify(body),
		});
		expect(res.status, `${method} ${path}`).toBe(200);
		return res.json<T>();
	};

	const agent = {
		kind: "agent",
		name: "Test agent",
		connectionId: "conn",
		canPublish: true,
		canShare: true,
		canDelete: false,
	} as const;
	await env.DB.prepare("INSERT INTO connections(id,name,client_id,created_at) VALUES('conn','Test agent','x',1)").run();
	const c = newCtx(new Request(env.PUBLIC_URL), env, createExecutionContext());
	const send = async (html: string, target: { pageId?: string; baseVersion?: number } = {}) => {
		const { url } = await createUploadLink(c, agent, { ...target, meta: { chatUrl: "https://claude.ai/chat/1" } });
		const res = await request(`${url}?name=plan.html`, { method: "PUT", body: html });
		expect(res.status).toBe(200);
		return res.json<PublishResult>();
	};
	const first = await send("<title>Launch plan</title><h1>Launch plan</h1><p>First draft with zebra.</p>");
	expect(first).toMatchObject({ version: 1, title: "Launch plan" });
	await send("<title>Launch plan</title><h1>Launch plan</h1><p>Second draft.</p>", {
		pageId: first.id,
		baseVersion: 1,
	});

	const page = await api<PageDetail>(`/api/pages/${first.id}`);
	expect(page.versions.map((v) => [v.n, v.agent, v.chatUrl])).toEqual([
		[2, "Test agent", "https://claude.ai/chat/1"],
		[1, "Test agent", "https://claude.ai/chat/1"],
	]);
	const own = await request(page.versions[0].viewUrl);
	expect(await own.text()).toContain("Second draft.");

	for (const path of [`/api/pages/${first.id}`, `/${first.id}/raw`, "/api/pages"])
		expect((await request(path)).status, path).toBe(401);
	expect(await (await request(`/${first.id}`)).text()).not.toContain("Launch");

	const share = await api<ShareInfo>(`/api/pages/${first.id}/shares`, "POST", { version: 1 });
	const path = new URL(share.url).pathname;
	const shared = await request(path);
	const html = await shared.text();
	expect(shared.status).toBe(200);
	expect(shared.headers.get("X-Robots-Tag")).toBe("all");
	expect(html).toContain('property="og:title"');
	expect(html).toContain("zebra");
	expect(html).not.toContain(first.id);
	const frame = /<iframe[^>]+src="([^"]+)"/.exec(html)![1].replaceAll("&amp;", "&");
	expect(await (await request(frame)).text()).toContain("First draft with zebra.");
	expect((await request(frame.replace("/1/", "/2/"))).status).toBe(404);
	expect(await (await request(`${path}/md`)).text()).toContain("First draft with zebra.");
	expect(await (await request("/sitemap.xml")).text()).toContain(share.url);

	await api(`/api/shares/${share.id}`, "PATCH", { version: "latest" });
	expect((await request(frame)).status).toBe(404);
	expect(await (await request(`${path}/md`)).text()).toContain("Second draft.");

	await api(`/api/shares/${share.id}`, "PATCH", { on: false });
	expect((await request(path)).status).toBe(410);
	expect((await request(frame.replace("/1/", "/2/"))).status).toBe(404);
	expect(await (await request("/sitemap.xml")).text()).not.toContain(share.url);
});

it("sends a signed-out browser to sign in for a page file, and gives programs a 401", async () => {
	const html = { headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" } };
	for (const path of ["/abcdefghij/raw", "/abcdefghij/md", "/abcdefghij/v3/raw?a=1&b=2"]) {
		const res = await request(path, html);
		expect(res.status, path).toBe(302);
		expect(res.headers.get("Location"), path).toBe(`/login?next=${encodeURIComponent(path)}`);
		expect((await request(path)).status, path).toBe(401);
		expect((await request(path, { headers: { Accept: "*/*" } })).status, path).toBe(401);
	}
	expect((await request("/api/pages", html)).status).toBe(401);
	expect((await request("/api/pages/abcdefghij", html)).status).toBe(401);
});
