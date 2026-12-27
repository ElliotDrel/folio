import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { type Actor, newCtx, OWNER } from "../worker/ctx.ts";
import { extractText } from "../worker/lib/html-text.ts";
import { contentType, enc, hashSecret } from "../worker/lib/util.ts";
import { matchRoute } from "../worker/router.ts";
import { pageRoutes } from "../worker/routes/pages.ts";
import { addComment, deleteComment, setResolved } from "../worker/services/comments.ts";
import { broadcast, connectLive } from "../worker/services/live.ts";
import {
	getPage,
	getVersion,
	listPages,
	pageId,
	publish,
	purgeTrash,
	restoreVersion,
	trashPage,
	updatePage,
} from "../worker/services/pages.ts";
import {
	createUploadLink,
	downloadUrl,
	editPage,
	publishRemoteFile,
	receiveUpload,
	serveDownload,
} from "../worker/services/uploads.ts";

vi.mock("../worker/services/content.ts", () => ({ viewUrl: async () => "https://content.invalid/" }));
vi.mock("../worker/services/checks.ts", () => ({ staticWarnings: async () => [], inspectVersion: async () => {} }));
vi.mock("../worker/services/shares.ts", () => ({ listShares: async () => [] }));
const contexts: ExecutionContext[] = [];
function context(path = "/", init?: RequestInit) {
	const exec = createExecutionContext();
	contexts.push(exec);
	return newCtx(new Request(env.PUBLIC_URL + path, init), env, exec);
}
afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => waitOnExecutionContext(c)));
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
async function input(source: string, id: string | null = null, base: number | null = null, name = "index.html") {
	const key = `files/${id ?? pageId()}/${crypto.randomUUID()}/${name}`;
	await env.FILES.put(key, source);
	return {
		pageId: id,
		baseVersion: base,
		files: [{ key, name, type: contentType(name), sha256: await hashSecret(source), size: enc.encode(source).length }],
		meta: {},
	};
}
async function create(source = "<title>Start</title><p>abc</p>") {
	return publish(context(), OWNER, await input(source));
}
it("serializes two publishers on the same base and preserves only the winner", async () => {
	const { id } = await create();
	const attempts = await Promise.all(["second", "third"].map((s) => input(s, id, 1)));
	const results = await Promise.allSettled(attempts.map((a) => publish(context(), OWNER, a)));
	expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
	for (const [i, r] of results.entries()) {
		if (r.status === "rejected") expect(r.reason).toMatchObject({ status: 409, message: expect.stringContaining("2") });
		expect(!!(await env.FILES.head(attempts[i].files[0].key))).toBe(r.status === "fulfilled");
	}
	expect((await getPage(context(), id)).versions.map((v) => v.n)).toEqual([2, 1]);
});
it("retains files after waitUntil throws and deletes only new keys on a failed batch", async () => {
	const c = context(),
		first = await input("first");
	c.waitUntil = () => {
		throw Error("closed");
	};
	const { id } = await publish(c, OWNER, first);
	const bad = await input("bad", id, 1, "new.html");
	await env.DB.prepare("CREATE TRIGGER fail BEFORE INSERT ON versions BEGIN SELECT RAISE(ABORT,'failure'); END").run();
	try {
		await expect(publish(context(), OWNER, { ...bad, meta: { keepFiles: true, entry: "new.html" } })).rejects.toThrow();
	} finally {
		await env.DB.prepare("DROP TRIGGER fail").run();
	}
	expect(await env.FILES.head(first.files[0].key)).toBeTruthy();
	expect(await env.FILES.head(bad.files[0].key)).toBeNull();
	expect((await getVersion(c, id, "latest"))?.n).toBe(1);
});
it("deduplicates, restores shared keys, then purges", async () => {
	const c = context(),
		a = await input("one");
	const { id } = await publish(c, OWNER, a);
	const same = await input("one", id, 1);
	expect(await publish(c, OWNER, same)).toMatchObject({ version: 1, unchanged: true });
	expect(await env.FILES.head(same.files[0].key)).toBeNull();
	const b = await input("two", id, 1);
	await publish(c, OWNER, b);
	expect((await restoreVersion(c, OWNER, id, 1)).version).toBe(3);
	expect((await getVersion(c, id, 3))?.files).toEqual(a.files);
	await trashPage(c, OWNER, id);
	await env.DB.prepare("UPDATE pages SET deleted_at=1 WHERE id=?").bind(id).run();
	await purgeTrash(c);
	expect(await getVersion(c, id, 1, { includeTrash: true })).toBeNull();
	for (const f of [...a.files, ...b.files]) expect(await env.FILES.head(f.key)).toBeNull();
});
it("extracts structured text, ignores inactive content and truncates by byte", async () => {
	const source =
		'<title>A &amp; B</title><script>hidden</script><style>hidden</style><template><b>hidden</b></template><h2>Hi</h2><ul><li>item</li></ul><a href="/go">go</a><img alt="cat" src="a"><table><tr><th>Col</th></tr></table><pre><code>a &lt; b</code></pre>';
	const { title, body, markdown } = await extractText("a.html", source);
	expect(title).toBe("A & B");
	expect(body).not.toContain("hidden");
	for (const s of ["## Hi", "- item", "[go](/go)", "![cat](a)", "| Col |", "a < b"]) expect(markdown).toContain(s);
	const big = await extractText("a.md", "日".repeat(310000));
	expect(big.truncated).toBe(true);
	expect(enc.encode(big.markdown).length).toBe(900000);
});
it("searches prefixes, tags, punctuation and hostile text with stable pagination", async () => {
	const c = context();
	const { id } = await create("<h2>Elephant</h2><p>!!</p>");
	await create("<h1>Other</h1><p>elephants</p>");
	const first = await listPages(c, { q: "elep", limit: 1 });
	expect(first.pages[0]).toMatchObject({ id, snippet: "\x01Elephant\x02" });
	expect((await listPages(c, { q: "elep", cursor: first.nextCursor! })).pages[0].id).not.toBe(id);
	expect((await listPages(c, { q: "!!" })).pages[0].snippet).toContain("\x01!!\x02");
	for (const q of ['" OR a:* NOT )', "NEAR(**", "'", "-", "💥", "\0", "*".repeat(800)]) await listPages(c, { q });
	await updatePage(c, OWNER, id, { tags: ["UniqueTag"], title: "New title" });
	expect((await listPages(c, { q: "unique", tag: "uniquetag" })).pages[0].title).toBe("New title");
});
async function link() {
	const actor: Actor = {
		kind: "agent",
		name: "Agent",
		connectionId: crypto.randomUUID(),
		canDelete: false,
		canShare: false,
		canPublish: true,
	};
	await env.DB.prepare("INSERT INTO connections(id,name,client_id,created_at) VALUES(?,'Agent','app',1)")
		.bind(actor.connectionId)
		.run();
	const { url } = await createUploadLink(context(), actor, { meta: {} });
	const secret = url.split("/").pop()!;
	return {
		actor,
		send: (body: BodyInit, path = "", headers?: HeadersInit) =>
			receiveUpload(context(`/u/${secret}${path}`, { method: "PUT", body, headers }), secret),
	};
}
it("releases failures, rejects traversal, accepts odd names and replays only equal bytes", async () => {
	const { send } = await link();
	for (const name of ["../x", "a/../../x", "a//x", "x\n.html", "C:\\bad"])
		await expect(send("bad", `?name=${encodeURIComponent(name)}`)).rejects.toMatchObject({ status: 400 });
	const path = "?name=folder%2FReport%20(2)%2B.html";
	const result = await send("<h1>A</h1>", path);
	expect(await send("<h1>A</h1>", path)).toEqual(result);
	await expect(send("new", path)).rejects.toMatchObject({ status: 409 });
	const signed = (await downloadUrl(context(), result.id, 1, "folder/Report (2)+.html")).split("/").pop()!;
	const response = await serveDownload(context(), signed);
	expect(response.headers.get("Content-Disposition")).toContain("attachment");
	expect(response.headers.get("Content-Security-Policy")).toContain("sandbox");
	expect(new TextDecoder().decode(await response.arrayBuffer())).toBe("<h1>A</h1>");
	await expect(serveDownload(context(), `${signed}x`)).rejects.toMatchObject({ status: 403 });
});
it("rechecks live connection permissions", async () => {
	const { actor, send } = await link();
	await env.DB.prepare("UPDATE connections SET revoked_at=1 WHERE id=?").bind(actor.connectionId).run();
	await expect(send("bad")).rejects.toMatchObject({ status: 403 });
	await expect(createUploadLink(context(), actor, { meta: {} })).rejects.toMatchObject({ status: 403 });
});
it("keeps multipart assets across literal edits, reports match counts and serves inert raw source", async () => {
	const { send } = await link();
	const form = new FormData();
	form.append("file", new Blob(["a"]), "assets/a.css");
	form.append("file", new Blob(["<p>abc abc</p>"]), "index.html");
	const { id } = await send(form);
	for (const [oldText, count] of [
		["abc", 2],
		["zzz", 0],
	] as const)
		await expect(editPage(context(), OWNER, id, 1, [{ oldText, newText: "x" }], {})).rejects.toThrow(
			`Edit 1 had ${count} matches`,
		);
	await editPage(context(), OWNER, id, 1, [{ oldText: "abc", newText: "$&", replaceAll: true }], {});
	expect((await getVersion(context(), id, 2))?.files).toHaveLength(2);
	const match = matchRoute(pageRoutes, "GET", `/${id}/v2/raw`)!;
	expect(match.route.guard).toBe("session");
	const res = await match.route.handler(context(), match.params);
	expect(res.headers.get("Content-Type")).toContain("text/plain");
	expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
	expect(await res.text()).toBe("<p>$& $&</p>");
});
it("refuses off-host redirects before fetching them", async () => {
	const mock = vi.fn(async () => Response.redirect("https://other.invalid/", 302));
	vi.stubGlobal("fetch", mock);
	await expect(
		publishRemoteFile(
			context(),
			{ kind: "agent", name: "ChatGPT", connectionId: "x", canPublish: true, canShare: false, canDelete: false },
			{ downloadUrl: "https://files.oaiusercontent.com/file", fileId: "redirect" },
			{ meta: {} },
		),
	).rejects.toMatchObject({ status: 400 });
	expect(mock).toHaveBeenCalledTimes(1);
});
it("allows one reply level and cascades deletion", async () => {
	const c = context(),
		{ id } = await create();
	const [root] = await addComment(c, OWNER, id, { body: "comment" });
	const [, reply] = await addComment(c, OWNER, id, { body: "reply", parentId: root.id });
	await expect(addComment(c, OWNER, id, { body: "nested", parentId: reply.id })).rejects.toMatchObject({ status: 400 });
	expect((await setResolved(c, OWNER, root.id, true))[0].resolvedVersion).toBe(1);
	expect(await deleteComment(c, OWNER, root.id)).toEqual([]);
});
it("guards the live room and delivers welcome, pong and events", async () => {
	await expect(connectLive(context())).rejects.toMatchObject({ status: 403 });
	const c = context("/api/live", { headers: { Upgrade: "websocket", Origin: env.PUBLIC_URL } });
	const socket = (await connectLive(c)).webSocket!;
	const next = () =>
		new Promise((resolve) => socket.addEventListener("message", (e) => resolve(e.data), { once: true }));
	const welcome = next();
	socket.accept();
	try {
		expect(await welcome).toBe('{"type":"welcome"}');
		const pong = next();
		socket.send("ping");
		expect(await pong).toBe("pong");
		const event = next();
		broadcast(c, { type: "shares", pageId: "p" });
		expect(await event).toBe('{"type":"shares","pageId":"p"}');
	} finally {
		socket.close();
	}
});

it("filters live shares and trash independently of global tag counts", async () => {
	const c = context(),
		{ id } = await create();
	await updatePage(c, OWNER, id, { tags: ["onlylive"] });
	await env.DB.prepare(
		"INSERT INTO shares(id,page_id,version,google,created_by,created_at,updated_at) VALUES(?,?,1,0,'You',1,1)",
	)
		.bind(crypto.randomUUID(), id)
		.run();
	expect((await listPages(c, { tag: "onlylive", filter: "shared" })).pages[0].id).toBe(id);
	await trashPage(c, OWNER, id);
	const trash = await listPages(c, { tag: "onlylive", filter: "trash" });
	expect(trash.pages[0].id).toBe(id);
	expect(trash.tags.onlylive).toBeUndefined();
});
it("rejects an oversized streamed entry and releases the same link for retry", async () => {
	const { send } = await link();
	const data = new Uint8Array((10 << 20) + 1);
	await expect(send(data, "?name=index.html")).rejects.toMatchObject({ status: 413 });
	const result = await send("# Document", "", { "Content-Disposition": "attachment; filename=notes.md" });
	expect(result.title).toBe("Document");
	expect((await getVersion(context(), result.id, 1))?.markdown).toBe("# Document");
});
it("keeps the files when a commit succeeds but its reply is lost", async () => {
	const c = context();
	const real = c.db;
	c.db = new Proxy(real, {
		get(db, prop) {
			if (prop === "batch")
				return async (statements: D1PreparedStatement[]) => {
					await db.batch(statements);
					throw Error("connection lost");
				};
			const value = Reflect.get(db, prop);
			return typeof value === "function" ? value.bind(db) : value;
		},
	});
	const attempt = await input("<p>saved</p>");
	const result = await publish(c, OWNER, attempt);
	expect(result.version).toBe(1);
	expect(await env.FILES.head(attempt.files[0].key)).not.toBeNull();
});
it("keeps only web addresses as chat links", async () => {
	const { id } = await publish(context(), OWNER, {
		...(await input("<p>chat</p>")),
		meta: { chatUrl: "javascript:alert(1)" },
	});
	expect((await getPage(context(), id)).versions[0].chatUrl).toBe("");
});
