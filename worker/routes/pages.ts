import { type Ctx, OWNER } from "../ctx.ts";
import { bool, HttpError, int, json, optStr, readJSON, str, strList } from "../lib/util.ts";
import type { Handler, Route } from "../router.ts";
import { addComment, deleteComment, feedback, listComments, setResolved } from "../services/comments.ts";
import { connectLive } from "../services/live.ts";
import { serveSheet } from "../services/look.ts";
import {
	getPage,
	getVersion,
	listPages,
	recoverPage,
	restoreVersion,
	trashPage,
	updatePage,
} from "../services/pages.ts";
import { receiveUpload, serveDownload } from "../services/uploads.ts";

function route(method: string, path: string, handler: Handler, guard: Route["guard"] = "session"): Route {
	return { method, path, handler, guard };
}
async function version(c: Ctx, id: string, n: string | undefined) {
	if (n !== undefined && !/^[1-9]\d*$/.test(n)) throw new HttpError(404, "Check the version number.");
	const v = await getVersion(c, id, n ? Number(n) : "latest", { includeTrash: true });
	if (!v) throw new HttpError(404, "Check the page id and version.");
	return v;
}
function source(raw: boolean): Handler {
	return async (c, { id, version: segment }) => {
		if (segment !== undefined && !/^v[1-9]\d*$/.test(segment)) throw new HttpError(404, "Check the version path.");
		const v = await version(c, id, segment?.slice(1));
		const headers = new Headers({
			"Content-Type": "text/plain; charset=utf-8",
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "sandbox; default-src 'none'",
			"Cache-Control": "private, no-store",
		});
		if (!raw) {
			headers.set("X-Markdown-Truncated", String(v.markdownTruncated));
			return new Response(v.markdown, { headers });
		}
		const entry = v.files.find((f) => f.name === v.entry);
		const obj = entry && (await c.files.get(entry.key));
		if (!obj) throw new HttpError(404, "Entry file missing.");
		return new Response(obj.body, { headers });
	};
}
export const pageRoutes: Route[] = [
	route("GET", "/api/live", connectLive),
	route("GET", "/api/pages", async (c) => {
		const params = c.url.searchParams;
		const filter = params.get("filter") || "all";
		if (filter !== "all" && filter !== "shared" && filter !== "trash")
			throw new HttpError(400, "Choose all, shared or trash.");
		return json(
			200,
			await listPages(c, {
				filter,
				q: params.get("q") ?? "",
				tag: params.get("tag") ?? "",
				cursor: params.get("cursor") ?? "",
				limit: Number(params.get("limit")),
			}),
		);
	}),
	route("GET", "/api/pages/{id}", async (c, { id }) => json(200, await getPage(c, id))),
	route("PATCH", "/api/pages/{id}", async (c, { id }) => {
		const b = await readJSON(c.req);
		await updatePage(c, OWNER, id, { title: optStr(b, "title"), tags: strList(b, "tags"), pinned: bool(b, "pinned") });
		return json(200, await getPage(c, id));
	}),
	route("DELETE", "/api/pages/{id}", async (c, { id }) => {
		await trashPage(c, OWNER, id);
		return json(200, { ok: true });
	}),
	route("POST", "/api/pages/{id}/recover", async (c, { id }) => {
		await recoverPage(c, OWNER, id);
		return json(200, await getPage(c, id));
	}),
	route("POST", "/api/pages/{id}/restore", async (c, { id }) => {
		await restoreVersion(c, OWNER, id, int(await readJSON(c.req), "version"));
		return json(200, await getPage(c, id));
	}),
	route("GET", "/api/pages/{id}/versions/{n}/markdown", async (c, { id, n }) => {
		const v = await version(c, id, n);
		return json(200, { markdown: v.markdown, truncated: v.markdownTruncated });
	}),
	route("POST", "/api/pages/{id}/comments", async (c, { id }) => {
		const b = await readJSON(c.req);
		return json(
			200,
			await addComment(c, OWNER, id, {
				body: str(b, "body"),
				version: int(b, "version"),
				quote: optStr(b, "quote"),
				parentId: optStr(b, "parentId"),
			}),
		);
	}),
	route("PATCH", "/api/comments/{id}", async (c, { id }) => {
		const resolved = bool(await readJSON(c.req), "resolved");
		if (resolved === undefined) throw new HttpError(400, "Set resolved to true or false.");
		return json(200, await setResolved(c, OWNER, id, resolved));
	}),
	route("DELETE", "/api/comments/{id}", async (c, { id }) => json(200, await deleteComment(c, OWNER, id))),
	...["PUT", "POST"].map((method) =>
		route(
			method,
			"/u/{secret}",
			async (c, { secret }) => {
				const result = await receiveUpload(c, secret);
				return json(200, {
					...result,
					comments: feedback(await listComments(c, result.id)),
					next: "Call see_page to check how it looks and fix what is wrong. Then handle any unresolved comments.",
				});
			},
			"public",
		),
	),
	route("GET", "/look/{token}", (c, { token }) => serveSheet(c, token), "public"),
	route("GET", "/d/{signed}", (c, { signed }) => serveDownload(c, signed), "public"),
	...["raw", "md"].flatMap((ext) => [
		route("GET", `/{id}/${ext}`, source(ext === "raw")),
		route("GET", `/{id}/{version}/${ext}`, source(ext === "raw")),
	]),
];
