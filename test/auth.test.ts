import { createExecutionContext, createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";

vi.hoisted(() => vi.resetModules());

import worker from "../worker/index.ts";
import { hashSecret } from "../worker/lib/util.ts";

vi.mock("../worker/services/content.ts", () => ({
	serveContentHost: async () => new Response("content only", { status: 404 }),
}));
vi.mock("../worker/services/pages.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../worker/services/pages.ts")>()),
	purgeTrash: async () => {
		throw new Error("Purge unavailable");
	},
}));
const origin = "https://folio.example";
const content = "https://content.example";
const bindings = {
	...env,
	PUBLIC_URL: origin,
	CONTENT_URL: content,
	ASSETS: { fetch: async (req: Request) => new Response(req.url) },
} as unknown as Env;
function fetchPath(path: string, init?: RequestInit) {
	return worker.fetch(
		new Request(new URL(path, origin), init) as Parameters<typeof worker.fetch>[0],
		{ ...bindings },
		createExecutionContext(),
	);
}
const setup = (token: string, ip = "192.0.2.1") =>
	fetchPath("/api/auth/setup", {
		method: "POST",
		headers: { origin, "CF-Connecting-IP": ip },
		body: JSON.stringify({ token }),
	});
it("separates hosts, serves only shell routes and secures errors", async () => {
	expect(await (await fetchPath(`${content}/api/me`)).text()).toBe("content only");
	expect((await fetchPath("https://unknown.example/mcp")).status).toBe(404);
	expect((await fetchPath("/api/me", { headers: { Host: "unknown.example" } })).status).toBe(404);
	expect((await fetchPath("/other")).status).toBe(404);
	for (const path of ["/", "/setup", "/authorize", "/abcdefghij/v2", "/abcdefghij/compare"])
		expect(await (await fetchPath(path)).text()).toBe(`${origin}/index.html`);
	const r = await fetchPath("/api/oauth/request");
	expect(r.status).toBe(401);
	expect(r.headers.get("content-security-policy")).toContain(
		`frame-src ${content}; connect-src 'self' wss://folio.example`,
	);
	expect(r.headers.get("strict-transport-security")).toBeTruthy();
	expect(r.headers.get("x-robots-tag")).toBe("noindex");
	expect((await fetchPath("/api/oauth/decision", { method: "POST" })).status).toBe(401);
});
it("hashes 30-day host cookies and rejects cross-origin changes", async () => {
	const r = await setup(env.SETUP_TOKEN);
	const value = r.headers.get("set-cookie")!;
	expect(value).toMatch(/^__Host-folio_session=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
	const cookie = value.split(";")[0];
	expect(await env.DB.prepare("SELECT hash FROM sessions").first("hash")).toBe(await hashSecret(cookie.split("=")[1]));
	for (const source of ["https://evil.example", "", origin]) {
		const res = await fetchPath("/api/auth/logout", { method: "POST", headers: { cookie, origin: source } });
		expect(res.status).toBe(source === origin ? 200 : 403);
	}
	expect((await fetchPath("/api/connections", { headers: { cookie } })).status).toBe(401);
});
it("caps concurrent guesses per address and across addresses", async () => {
	await env.DB.prepare("DELETE FROM failures").run();
	const tries = await Promise.all(Array.from({ length: 8 }, () => setup("wrong")));
	expect(tries.filter((r) => r.status === 401)).toHaveLength(5);
	expect((await setup(env.SETUP_TOKEN)).status).toBe(429);
	await env.DB.prepare("UPDATE failures SET count=49 WHERE key='setup:global'").run();
	expect((await setup("wrong", "192.0.2.2")).status).toBe(401);
	expect((await setup(env.SETUP_TOKEN, "192.0.2.3")).status).toBe(429);
});
it("cleans expired records even if the trash purge fails", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		await env.DB.batch([
			env.DB.prepare("INSERT INTO sessions(hash,expires_at) VALUES ('expired',1),('valid',?)").bind(Date.now() + 60000),
			env.DB.prepare("INSERT INTO challenges VALUES ('expired','login','value',1)"),
			env.DB.prepare("INSERT INTO uploads(hash,meta,connection_id,expires_at) VALUES ('expired','{}','id',1)"),
			env.DB.prepare("INSERT INTO failures(key,count,first_at) VALUES ('expired',2,1)"),
		]);
		await worker.scheduled(createScheduledController(), bindings, createExecutionContext());
		expect(log).toHaveBeenCalledTimes(1);
		for (const table of ["sessions", "challenges", "uploads"])
			expect(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE expires_at=1`).first()).toBeNull();
		expect(await env.DB.prepare("SELECT 1 FROM failures WHERE key='expired'").first()).toBeNull();
		expect(await env.DB.prepare("SELECT 1 FROM sessions WHERE hash='valid'").first()).toBeTruthy();
	} finally {
		log.mockRestore();
	}
});
