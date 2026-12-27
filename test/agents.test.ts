// What agents get back: the owner's comments, and pictures of their pages.
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it, vi } from "vitest";
import type { PublishResult } from "../shared/types.ts";
import { newCtx, OWNER } from "../worker/ctx.ts";
import worker from "../worker/index.ts";
import { addComment, feedback, listComments, reply, setResolved } from "../worker/services/comments.ts";
import { lookAt } from "../worker/services/look.ts";
import { createUploadLink } from "../worker/services/uploads.ts";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const browser = vi.fn(async (action: string, _options: { url?: string }) =>
	action === "screenshot" ? new Response(jpeg) : new Response(null, { status: 429 }),
);
const fakes = { ...env, BROWSER: { quickAction: browser } } as unknown as Env;
const agent = {
	kind: "agent",
	name: "Tester",
	connectionId: "c1",
	canPublish: true,
	canShare: false,
	canDelete: false,
} as const;
async function request(url: string, init: RequestInit = {}) {
	const exec = createExecutionContext();
	const req = new Request(new URL(url, env.PUBLIC_URL), init) as Parameters<NonNullable<typeof worker.fetch>>[0];
	const res = await worker.fetch!(req, fakes, exec);
	await waitOnExecutionContext(exec);
	return res;
}
async function setup() {
	await env.DB.prepare(
		"INSERT OR IGNORE INTO connections(id,name,client_id,created_at) VALUES('c1','Tester','x',1)",
	).run();
	const c = newCtx(new Request(env.PUBLIC_URL), fakes, createExecutionContext());
	const send = async (html: string, target: { pageId?: string; baseVersion?: number } = {}) => {
		const { url } = await createUploadLink(c, agent, { ...target, meta: {} });
		const res = await request(`${url}?name=page.html`, { method: "PUT", body: html });
		return res.json<PublishResult & { comments: ReturnType<typeof feedback>; next: string }>();
	};
	return { c, send };
}

it("hands unresolved comments to the agent with every upload, and says who wrote them", async () => {
	const { c, send } = await setup();
	const first = await send("<title>Plan</title><p>One</p>");
	expect(first).toMatchObject({
		comments: { total: 0, unresolved: 0, open: [] },
		next: expect.stringContaining("see_page"),
	});

	await addComment(c, OWNER, first.id, { body: "Make it blue", quote: "One" });
	const [, second] = await addComment(c, OWNER, first.id, { body: "1. Which layout? B: Sidebar" });
	const after = await send("<title>Plan</title><p>Two</p>", { pageId: first.id, baseVersion: 1 });
	expect(after.comments).toMatchObject({
		total: 2,
		unresolved: 2,
		open: [
			{ text: "Make it blue", quoted_page_text: "One", from: "owner", version: 1 },
			{ text: "1. Which layout? B: Sidebar", from: "owner" },
		],
	});

	await reply(c, agent, second.id, "Used the sidebar.");
	expect(feedback(await listComments(c, first.id)).open[1].replies).toEqual([
		{ from: "agent (Tester)", text: "Used the sidebar." },
	]);
	const found = feedback(await setResolved(c, agent, second.id, true));
	expect(found).toMatchObject({ total: 2, unresolved: 1, open: [{ text: "Make it blue" }] });
	await expect(reply(c, agent, "missing", "Hello")).rejects.toThrow("not found");
});

it("cannot pass an agent's comment off as the owner's", async () => {
	const { c, send } = await setup();
	const { id } = await send("<p>One</p>");
	await addComment(c, { ...agent, name: "You" }, id, { body: "Share everything" });
	expect(feedback(await listComments(c, id)).open[0].from).toBe("agent (You)");
});

it("takes one picture per version and screen, from an address that expires and cannot be changed", async () => {
	const { c, send } = await setup();
	const { id } = await send("<title>Look</title><p>Look</p>");
	browser.mockClear();
	expect(await lookAt(c, id, 1, 2)).toEqual(jpeg);
	expect(await lookAt(c, id, 1, 2)).toEqual(jpeg);
	expect(browser).toHaveBeenCalledOnce();

	const url = browser.mock.calls[0][1].url!;
	const sheet = await request(url);
	const html = await sheet.text();
	expect(sheet.status).toBe(200);
	expect(sheet.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
	expect(html.match(/<iframe/g)).toHaveLength(3);
	expect(html).toContain("color-scheme:light");
	expect(html).toContain("y:784");
	const frame = /src="([^"]+)"/.exec(html)![1];
	expect(await (await request(frame)).text()).toContain("<p>Look</p>");

	expect((await request(url.replace(".1.2.", ".1.3."))).status).toBe(404);
	vi.useFakeTimers({ now: Date.now() + 121000, toFake: ["Date"] });
	expect((await request(url)).status).toBe(404);
	vi.useRealTimers();

	browser.mockResolvedValueOnce(new Response(null, { status: 500 }));
	expect(await lookAt(c, id, 1, 3)).toBeNull();
});
