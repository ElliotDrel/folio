// Pages, versions and search. Owner: backend-core.
import type { PageDetail, PageList, PageWarning, PublishResult } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";

/** A stored file. `key` is its R2 object. */
export interface StoredFile {
	name: string;
	size: number;
	type: string;
	sha256: string;
	key: string;
}

export interface VersionRow {
	pageId: string;
	n: number;
	entry: string;
	files: StoredFile[];
	markdown: string;
	markdownTruncated: boolean;
	warnings: PageWarning[];
	createdAt: number;
}

export interface PublishMeta {
	title?: string;
	tags?: string[];
	message?: string;
	entry?: string;
	chatTitle?: string;
	chatUrl?: string;
	/** Keep the previous version's files that were not sent again. */
	keepFiles?: boolean;
}

export interface PublishInput {
	/** null creates a page. */
	pageId: string | null;
	/** Required for an existing page. A different latest version is a 409. */
	baseVersion: number | null;
	meta: PublishMeta;
	/** Already in R2 under this upload's own keys. */
	files: StoredFile[];
	restoredFrom?: number;
}

export interface ListQuery {
	q?: string;
	tag?: string;
	filter?: "all" | "shared" | "trash";
	limit?: number;
	cursor?: string;
}

const todo = (): never => {
	throw new Error("not built yet");
};

export async function listPages(_c: Ctx, _query: ListQuery): Promise<PageList> {
	return todo();
}
/** 404 when missing. Pages in the trash are returned with deletedAt set. */
export async function getPage(_c: Ctx, _id: string): Promise<PageDetail> {
	return todo();
}
/** Version n, or the latest. null when missing. Includes pages in the trash only when asked. */
export async function getVersion(
	_c: Ctx,
	_pageId: string,
	_n: number | "latest",
	_opts?: { includeTrash?: boolean },
): Promise<VersionRow | null> {
	return todo();
}
export async function publish(_c: Ctx, _actor: Actor, _input: PublishInput): Promise<PublishResult> {
	return todo();
}
export async function restoreVersion(_c: Ctx, _actor: Actor, _pageId: string, _n: number): Promise<PublishResult> {
	return todo();
}
export async function updatePage(
	_c: Ctx,
	_actor: Actor,
	_pageId: string,
	_patch: { title?: string; tags?: string[]; pinned?: boolean },
): Promise<void> {
	return todo();
}
export async function trashPage(_c: Ctx, _actor: Actor, _pageId: string): Promise<void> {
	return todo();
}
export async function recoverPage(_c: Ctx, _actor: Actor, _pageId: string): Promise<void> {
	return todo();
}
/** Cron: deletes pages that have been in the trash for 30 days, and their files. */
export async function purgeTrash(_c: Ctx): Promise<void> {
	return todo();
}
