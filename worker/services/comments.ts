// Comments on a page. Owner: backend-core.
import type { CommentInfo } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";

const todo = (): never => {
	throw new Error("not built yet");
};

/** Oldest first. */
export async function listComments(_c: Ctx, _pageId: string): Promise<CommentInfo[]> {
	return todo();
}
export async function addComment(
	_c: Ctx,
	_actor: Actor,
	_pageId: string,
	_input: { body: string; version?: number; quote?: string; parentId?: string },
): Promise<CommentInfo[]> {
	return todo();
}
export async function setResolved(
	_c: Ctx,
	_actor: Actor,
	_commentId: string,
	_resolved: boolean,
): Promise<CommentInfo[]> {
	return todo();
}
/** Owner only. */
export async function deleteComment(_c: Ctx, _actor: Actor, _commentId: string): Promise<CommentInfo[]> {
	return todo();
}
