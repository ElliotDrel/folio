// Problems found in review, kept from coming back.
import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { type Actor, newCtx, OWNER } from "../worker/ctx.ts";
import {
	getPage,
	getVersion,
	listPages,
	purgeTrash,
	recoverPage,
	trashPage,
	updatePage,
} from "../worker/services/pages.ts";
import { createShare, resolveShare, updateShare } from "../worker/services/shares.ts";
import { createUploadLink, publishRemoteFile, receiveUpload } from "../worker/services/uploads.ts";

const agent: Actor = {
	kind: "agent",
	name: "Agent",
	connectionId: "agent",
	canPublish: true,
	canShare: true,
	canDelete: true,
};
const context = (path = "/", init?: RequestInit) =>
	newCtx(new Request(env.PUBLIC_URL + path, init), env, createExecutionContext());
async function connect() {
	await env.DB.prepare(
		"INSERT OR REPLACE INTO connections(id,name,client_id,created_at) VALUES('agent','Agent','x',1)",
	).run();
}
async function upload(body: BodyInit) {
	await connect();
	const { url } = await createUploadLink(context(), agent, { meta: {} });
	const secret = url.split("/u/")[1];
	return receiveUpload(
		context(`/u/${secret}?name=page.html`, { method: "PUT", body, duplex: "half" } as RequestInit),
		secret,
	);
}
afterEach(() => vi.unstubAllGlobals());

it("keeps a private rename out of links that are already shared", async () => {
	const { id } = await upload("<title>Public name</title><p>x</p>");
	const share = await createShare(context(), OWNER, id, {});
	await updatePage(context(), OWNER, id, { title: "Private name" });
	await updateShare(context(), OWNER, share.id, { name: "For Sam" });
	expect((await resolveShare(context(), share.id)).row?.title).toBe("Public name");
	await updateShare(context(), OWNER, share.id, { version: "latest" });
	expect((await resolveShare(context(), share.id)).row?.title).toBe("Private name");
});

it("publishes a repeated ChatGPT file once", async () => {
	await connect();
	vi.stubGlobal("fetch", async () => new Response("<title>From ChatGPT</title>"));
	const send = () =>
		publishRemoteFile(
			context(),
			agent,
			{ downloadUrl: "https://files.oaiusercontent.com/f", fileId: "file-1" },
			{ meta: {} },
		);
	expect((await send()).id).toBe((await send()).id);
});

it("refuses a file when permission is withdrawn while it arrives", async () => {
	const source = {
		async pull(controller: ReadableStreamDefaultController) {
			await env.DB.prepare("UPDATE connections SET can_publish=0 WHERE id='agent'").run();
			controller.enqueue(new TextEncoder().encode("<p>late</p>"));
			controller.close();
		},
	};
	// No read-ahead, so permission goes away only once Folio starts reading.
	const body = new ReadableStream(source, { highWaterMark: 0 });
	const before = (await env.FILES.list()).objects.length;
	await expect(upload(body)).rejects.toMatchObject({ status: 403 });
	expect((await env.FILES.list()).objects.length).toBe(before);
});

it("retries a purge after storage fails and never recovers a page that is being purged", async () => {
	const { id } = await upload("<p>old</p>");
	await env.FILES.put(`previews/${id}/1.png`, "x");
	await trashPage(context(), OWNER, id);
	await env.DB.prepare("UPDATE pages SET deleted_at=1 WHERE id=?").bind(id).run();
	const broken = context();
	broken.files = { list: () => Promise.reject(new Error("storage down")) } as unknown as R2Bucket;
	await expect(purgeTrash(broken)).rejects.toThrow("storage down");
	expect(await getVersion(context(), id, 1, { includeTrash: true })).not.toBeNull();
	await expect(recoverPage(context(), OWNER, id)).rejects.toMatchObject({ status: 404 });
	await purgeTrash(context());
	expect((await env.FILES.list({ prefix: `files/${id}/` })).objects).toEqual([]);
	expect((await env.FILES.list({ prefix: `previews/${id}/` })).objects).toEqual([]);
});

it("says how many links a page in the trash would bring back, but never lists it as shared", async () => {
	const { id } = await upload("<title>Party</title><p>x</p>");
	await createShare(context(), OWNER, id, {});
	const off = await createShare(context(), OWNER, id, {});
	await updateShare(context(), OWNER, off.id, { on: false });
	await trashPage(context(), OWNER, id);
	const find = async (filter: "shared" | "trash") =>
		(await listPages(context(), { filter })).pages.find((p) => p.id === id);
	expect(await find("trash")).toMatchObject({ liveShares: 1 });
	expect(await getPage(context(), id)).toMatchObject({ liveShares: 1 });
	expect(await find("shared")).toBeUndefined();
	await recoverPage(context(), OWNER, id);
	expect(await find("shared")).toMatchObject({ liveShares: 1 });
});
