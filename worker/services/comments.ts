import type { CommentInfo } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import { HttpError, newID } from "../lib/util.ts";
import { requirePermission } from "./connections.ts";
import { broadcast } from "./live.ts";

export async function listComments(c: Ctx, pageId: string): Promise<CommentInfo[]> {
	const rows = await c.db
		.prepare(
			`SELECT id,parent_id parentId,version,quote,body,author,from_agent fromAgent,created_at createdAt,resolved_at resolvedAt,resolved_by resolvedBy,resolved_version resolvedVersion FROM comments WHERE page_id=? ORDER BY created_at,rowid`,
		)
		.bind(pageId)
		.all<CommentInfo>();
	return rows.results.map((r) => ({ ...r, fromAgent: !!r.fromAgent }));
}
/** What an agent needs to act on: how many comments there are, and everything said in the open ones. */
export function feedback(comments: CommentInfo[]) {
	const threads = comments.filter((x) => x.parentId === null);
	const open = threads.filter((x) => x.resolvedAt === null);
	const said = (x: CommentInfo) => ({ from: x.fromAgent ? `agent (${x.author})` : "owner", text: x.body });
	return {
		total: threads.length,
		unresolved: open.length,
		open: open.map((x) => ({
			comment_id: x.id,
			version: x.version,
			...(x.quote && { quoted_page_text: x.quote }),
			...said(x),
			replies: comments.filter((r) => r.parentId === x.id).map(said),
		})),
	};
}
function changed(c: Ctx, pageId: string) {
	broadcast(c, { type: "comments", pageId });
	return listComments(c, pageId);
}
export async function addComment(
	c: Ctx,
	actor: Actor,
	pageId: string,
	input: { body: string; version?: number; quote?: string; parentId?: string },
): Promise<CommentInfo[]> {
	requirePermission(actor, "publish");
	if (!input.body.trim() || input.body.length > 20000 || (input.quote?.length ?? 0) > 20000)
		throw new HttpError(400, "Provide a comment and keep each field under 20,001 characters.");
	const parent = input.parentId ?? null;
	const row = await c.db
		.prepare(`INSERT INTO comments(id,page_id,parent_id,version,quote,body,author,from_agent,created_at)
 SELECT ?,p.id,?,v.n,?,?,?,?,? FROM pages p JOIN versions v ON v.page_id=p.id AND v.n=coalesce(?,p.latest)
 WHERE p.id=? AND p.deleted_at IS NULL AND (? IS NULL OR EXISTS(SELECT 1 FROM comments WHERE id=? AND page_id=p.id AND parent_id IS NULL)) RETURNING id`)
		.bind(
			newID(10),
			parent,
			input.quote ?? "",
			input.body.trim(),
			actor.name,
			Number(actor.kind === "agent"),
			Date.now(),
			input.version ?? null,
			pageId,
			parent,
			parent,
		)
		.first();
	if (!row)
		throw new HttpError(400, "Choose an existing page version and reply only to a top-level comment on that page.");
	return changed(c, pageId);
}
export async function reply(c: Ctx, actor: Actor, commentId: string, body: string) {
	const pageId = await c.db.prepare("SELECT page_id FROM comments WHERE id=?").bind(commentId).first<string>("page_id");
	if (!pageId) throw new HttpError(404, "Comment not found.");
	return addComment(c, actor, pageId, { body, parentId: commentId });
}
export async function setResolved(c: Ctx, actor: Actor, commentId: string, resolved: boolean): Promise<CommentInfo[]> {
	requirePermission(actor, "publish");
	const row = await c.db
		.prepare(
			`UPDATE comments SET resolved_at=?,resolved_by=?,resolved_version=CASE WHEN ? THEN (SELECT latest FROM pages WHERE id=page_id) END WHERE id=? RETURNING page_id`,
		)
		.bind(resolved ? Date.now() : null, resolved ? actor.name : "", Number(resolved), commentId)
		.first<{ page_id: string }>();
	if (!row) throw new HttpError(404, "Comment not found.");
	return changed(c, row.page_id);
}
export async function deleteComment(c: Ctx, actor: Actor, commentId: string): Promise<CommentInfo[]> {
	if (actor.kind !== "owner") throw new HttpError(403, "Only the owner can delete comments.");
	const row = await c.db
		.prepare("DELETE FROM comments WHERE id=? RETURNING page_id")
		.bind(commentId)
		.first<{ page_id: string }>();
	if (!row) throw new HttpError(404, "Comment not found.");
	return changed(c, row.page_id);
}
