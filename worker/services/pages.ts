// Pages, versions and search.
import type { PageDetail, PageList, PageSummary, PageWarning, PublishResult, VersionInfo } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import { extractText } from "../lib/html-text.ts";
import { baseName, cleanName, HttpError, hashSecret, newID, normTags, truncate } from "../lib/util.ts";
import { inspectVersion, staticWarnings } from "./checks.ts";
import { listComments } from "./comments.ts";
import { requirePermission } from "./connections.ts";
import { viewUrl } from "./content.ts";
import { background, broadcast } from "./live.ts";
import { listShares } from "./shares.ts";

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

type SummaryRow = Omit<PageSummary, "tags" | "pinned" | "url" | "viewUrl"> & {
	tags: string;
	pinned: number;
	score: number;
	entry: string;
};
const summaryColumns = `p.id,p.title,p.tags,p.pinned,p.latest version,v.agent,v.entry,p.created_at createdAt,p.updated_at updatedAt,p.deleted_at deletedAt,
 (SELECT count(*) FROM comments WHERE page_id=p.id AND parent_id IS NULL AND resolved_at IS NULL) openComments,
 (SELECT count(*) FROM shares WHERE page_id=p.id AND off_at IS NULL AND (expires_at IS NULL OR expires_at>?)) liveShares,
 (SELECT coalesce(sum(views),0) FROM shares WHERE page_id=p.id) views,
 (SELECT coalesce(sum(visitors),0) FROM shares WHERE page_id=p.id) visitors`;
const pageJoin = "pages p JOIN versions v ON v.page_id=p.id AND v.n=p.latest";
async function summary(c: Ctx, { score, tags, pinned, entry, ...row }: SummaryRow): Promise<PageSummary> {
	return {
		...row,
		url: `${c.publicUrl}/${row.id}`,
		tags: JSON.parse(tags),
		pinned: !!pinned,
		viewUrl: row.deletedAt === null ? await viewUrl(c, row.id, row.version, entry) : null,
	};
}
export async function listPages(c: Ctx, query: ListQuery): Promise<PageList> {
	const q = query.q?.trim().slice(0, 512) ?? "";
	const terms = q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 24);
	const limit = Math.max(1, Math.min(100, Math.floor(query.limit || 30)));
	const conditions = [query.filter === "trash" ? "p.deleted_at IS NOT NULL" : "p.deleted_at IS NULL"];
	const args: (string | number)[] = [Date.now()];
	let columns = "0 score";
	if (terms) {
		columns = "bm25(page_search,0,10,4,1) score,snippet(page_search,-1,char(1),char(2),'…',24) snippet";
		conditions.push("page_search MATCH ?");
		args.push(terms.map((t) => `"${t}"*`).join(" AND "));
	} else if (q) {
		const hay = "(page_search.title||' '||page_search.tags||' '||page_search.body)";
		columns += `,substr(${hay},max(1,instr(${hay},?)-60),min(60,instr(${hay},?)-1))||char(1)||?||char(2)||substr(${hay},instr(${hay},?)+length(?),90) snippet`;
		args.push(q, q, q, q, q, q);
		conditions.push(`instr(${hay},?)>0`);
	}
	if (query.tag) {
		conditions.push("EXISTS(SELECT 1 FROM json_each(p.tags) WHERE value=?)");
		args.push(normTags([query.tag])[0] ?? "");
	}
	if (query.filter === "shared") conditions.push("liveShares>0");
	if (query.cursor) {
		let cursor: unknown;
		try {
			cursor = JSON.parse(query.cursor);
		} catch {
			cursor = null;
		}
		if (
			!Array.isArray(cursor) ||
			cursor.length !== 4 ||
			!cursor.slice(0, 3).every(Number.isFinite) ||
			typeof cursor[3] !== "string"
		)
			throw new HttpError(400, "Use the nextCursor from the previous page.");
		conditions.push("(score,-p.pinned,-p.updated_at,p.id)>(?,?,?,?)");
		args.push(...cursor);
	}
	const sql = `SELECT ${summaryColumns},${columns} FROM ${pageJoin} ${q ? "JOIN page_search ON page_search.page_id=p.id" : ""} WHERE ${conditions.join(" AND ")} ORDER BY score,p.pinned DESC,p.updated_at DESC,p.id LIMIT ?`;
	const [rows, counts] = await Promise.all([
		c.db
			.prepare(sql)
			.bind(...args, limit + 1)
			.all<SummaryRow>(),
		c.db
			.prepare(
				"SELECT j.value tag,count(*) n FROM pages p,json_each(p.tags) j WHERE p.deleted_at IS NULL GROUP BY j.value",
			)
			.all<{ tag: string; n: number }>(),
	]);
	const last = rows.results[limit - 1];
	return {
		pages: await Promise.all(rows.results.slice(0, limit).map((r) => summary(c, r))),
		nextCursor:
			rows.results.length > limit ? JSON.stringify([last.score, -last.pinned, -last.updatedAt, last.id]) : null,
		tags: Object.fromEntries(counts.results.map((r) => [r.tag, r.n])),
	};
}
const missing = () => new HttpError(404, "Page or version not found. Check the id and version.");
type History = Omit<VersionInfo, "files" | "warnings" | "viewUrl"> & { files: string; warnings: string };
export async function getPage(c: Ctx, id: string): Promise<PageDetail> {
	const row = await c.db
		.prepare(`SELECT ${summaryColumns} FROM ${pageJoin} WHERE p.id=?`)
		.bind(Date.now(), id)
		.first<SummaryRow>();
	if (!row) throw missing();
	const [history, comments, shares] = await Promise.all([
		c.db
			.prepare(
				"SELECT n,entry,files,message,agent,chat_title chatTitle,chat_url chatUrl,restored_from restoredFrom,warnings,created_at createdAt FROM versions WHERE page_id=? ORDER BY n DESC",
			)
			.bind(id)
			.all<History>(),
		listComments(c, id),
		listShares(c, id),
	]);
	const versions = await Promise.all(
		history.results.map(async (r) => ({
			...r,
			files: (JSON.parse(r.files) as StoredFile[]).map(({ name, size, type }) => ({ name, size, type })),
			warnings: JSON.parse(r.warnings),
			viewUrl: await viewUrl(c, id, r.n, r.entry),
		})),
	);
	return { ...(await summary(c, row)), versions, comments, shares };
}
export async function getVersion(
	c: Ctx,
	pageId: string,
	n: number | "latest",
	opts?: { includeTrash?: boolean },
): Promise<VersionRow | null> {
	const row = await c.db
		.prepare(
			`SELECT page_id pageId,n,entry,files,markdown,markdown_truncated markdownTruncated,warnings,v.created_at createdAt FROM versions v JOIN pages p ON p.id=v.page_id WHERE p.id=? AND n=coalesce(?,p.latest) AND (? OR p.deleted_at IS NULL)`,
		)
		.bind(pageId, n === "latest" ? null : n, Number(!!opts?.includeTrash))
		.first<Omit<VersionRow, "files" | "warnings"> & { files: string; warnings: string }>();
	return row
		? {
				...row,
				files: JSON.parse(row.files),
				warnings: JSON.parse(row.warnings),
				markdownTruncated: !!row.markdownTruncated,
			}
		: null;
}

/** Chat links are rendered as links, so only web addresses are kept. */
function webUrl(raw = "") {
	const url = raw.trim();
	return /^https?:\/\//i.test(url) && url.length <= 2048 ? url : "";
}
function conflict(n: number) {
	return new HttpError(409, `Current version is ${n}. Read it and retry with base_version ${n}.`);
}
export function pageId() {
	return newID(7).slice(0, 10);
}
export function fileHash(files: StoredFile[], entry: string) {
	return hashSecret(
		JSON.stringify([entry, files.map((f) => [f.name, f.sha256]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]),
	);
}
export async function publish(c: Ctx, actor: Actor, input: PublishInput): Promise<PublishResult> {
	return commitUpload(c, actor, input);
}
type Receipt = { secretHash: string; contentHash: string };
function saveReceipt(c: Ctx, receipt: Receipt, result: PublishResult) {
	return c.db
		.prepare("UPDATE uploads SET result=?,content_hash=? WHERE hash=?")
		.bind(JSON.stringify(result), receipt.contentHash, receipt.secretHash);
}
export async function commitUpload(
	c: Ctx,
	actor: Actor,
	input: PublishInput,
	receipt?: Receipt,
): Promise<PublishResult> {
	const { meta, baseVersion, restoredFrom } = input;
	const owned = restoredFrom === undefined ? input.files.map((f) => f.key) : [];
	// The upload staged the files before a new page row existed.
	const id = input.pageId ?? owned[0]?.match(/^files\/([a-z2-7]{10})\//)?.[1] ?? pageId();
	let result: PublishResult;
	try {
		requirePermission(actor, "publish");
		const current =
			input.pageId === null
				? null
				: await c.db
						.prepare(
							`SELECT p.title,p.latest,v.files,v.entry,v.hash,v.warnings FROM ${pageJoin} WHERE p.id=? AND p.deleted_at IS NULL`,
						)
						.bind(id)
						.first<{ title: string; latest: number; files: string; hash: string; entry: string; warnings: string }>();
		if (input.pageId !== null && !current) throw missing();
		if (current && baseVersion !== current.latest) throw conflict(current.latest);
		const files = [...input.files];
		const names = new Set(files.map((f) => cleanName(f.name)));
		if (names.size !== files.length) throw new HttpError(400, "Send each file only once.");
		if (current && meta.keepFiles)
			for (const f of JSON.parse(current.files) as StoredFile[]) if (!names.has(f.name)) files.push(f);
		if (files.length > 200 || files.reduce((s, f) => s + f.size, 0) > 50 << 20)
			throw new HttpError(413, "Keep the page within 200 files and 50 MB.");
		const entry = meta.entry
			? cleanName(meta.entry)
			: current && meta.keepFiles
				? current.entry
				: (files.find((f) => f.name === "index.html")?.name ??
					files.find((f) => /\.html?$/i.test(f.name))?.name ??
					files[0]?.name);
		const file = files.find((f) => f.name === entry);
		if (!file) throw new HttpError(400, "Send the entry file or specify its name.");
		const html = /\.html?$/i.test(entry);
		if (html && file.size > 10 << 20) throw new HttpError(413, "Keep the HTML entry under 10 MB.");
		const hash = await fileHash(files, entry);
		const url = `${c.publicUrl}/${id}`;
		if (current?.hash === hash) {
			const unchanged = {
				id,
				url,
				version: current.latest,
				title: current.title,
				unchanged: true,
				warnings: JSON.parse(current.warnings),
			};
			if (owned.length) await c.files.delete(owned);
			if (receipt) await saveReceipt(c, receipt, unchanged).run();
			return unchanged;
		}
		const obj = await c.files.get(file.key);
		if (!obj) throw missing();
		const isText = html || file.type.startsWith("text/") || /\.(md|txt|json)$/i.test(entry);
		const source = isText ? await obj.text() : "";
		if (!isText) await obj.body.cancel();
		const text = await extractText(entry, source);
		const title = truncate(meta.title?.trim() || current?.title || text.title?.slice(0, 512) || baseName(entry), 160);
		const warnings = html ? await staticWarnings(source) : [];
		const now = Date.now();
		const base = current?.latest ?? 0;
		result = { id, url, title, version: base + 1, unchanged: false, warnings };
		const batch: D1PreparedStatement[] = [];
		if (!current)
			batch.push(
				c.db
					.prepare("INSERT INTO pages(id,title,latest,created_at,updated_at) VALUES(?,?,0,?,?)")
					.bind(id, title, now, now),
			);
		// A stale base makes the scalar subquery NULL. The NOT NULL constraint rolls back the entire batch.
		batch.push(
			c.db
				.prepare(`INSERT INTO versions(page_id,n,entry,files,hash,message,markdown,markdown_truncated,agent,connection_id,chat_title,chat_url,restored_from,warnings,created_at)
 VALUES(?,(SELECT latest+1 FROM pages WHERE id=? AND latest=? AND deleted_at IS NULL),?,?,?,?,?,?,?,?,?,?,?,?,?)`)
				.bind(
					id,
					id,
					base,
					entry,
					JSON.stringify(files),
					hash,
					truncate(meta.message ?? "", 2000),
					text.markdown,
					Number(text.truncated),
					actor.name,
					actor.kind === "agent" ? actor.connectionId : null,
					truncate(meta.chatTitle ?? "", 300),
					webUrl(meta.chatUrl),
					restoredFrom ?? null,
					JSON.stringify(warnings),
					now,
				),
			c.db
				.prepare(
					"UPDATE pages SET latest=latest+1,title=coalesce(?,title),tags=coalesce(?,tags),updated_at=? WHERE id=?",
				)
				.bind(meta.title?.trim() ? title : null, meta.tags ? JSON.stringify(normTags(meta.tags)) : null, now, id),
			c.db.prepare("DELETE FROM page_search WHERE page_id=?").bind(id),
			c.db
				.prepare(
					"INSERT INTO page_search(page_id,title,tags,body) SELECT id,title,(SELECT coalesce(group_concat(value,' '),'') FROM json_each(p.tags)),? FROM pages p WHERE id=?",
				)
				.bind(text.body, id),
		);
		if (receipt) batch.push(saveReceipt(c, receipt, result));
		try {
			await c.db.batch(batch);
		} catch (e) {
			// The reply can be lost after the commit went through. Those files must then survive.
			const saved = await c.db
				.prepare("SELECT files FROM versions WHERE page_id=? AND n=?")
				.bind(id, base + 1)
				.first<string>("files")
				.catch(() => undefined);
			if (saved === undefined) {
				owned.length = 0;
				throw e;
			}
			if (saved !== JSON.stringify(files)) {
				if (!current) throw e;
				const latest = await c.db
					.prepare("SELECT latest FROM pages WHERE id=? AND deleted_at IS NULL")
					.bind(id)
					.first<number>("latest");
				if (latest === null) throw missing();
				if (latest !== base) throw conflict(latest);
				throw e;
			}
		}
	} catch (e) {
		if (owned.length) await c.files.delete(owned);
		throw e;
	}
	broadcast(c, { type: "page", pageId: id, version: result.version });
	background(c, () => inspectVersion(c, id, result.version));
	return result;
}

export async function restoreVersion(c: Ctx, actor: Actor, pageId: string, n: number): Promise<PublishResult> {
	requirePermission(actor, "publish");
	const latest = await c.db
		.prepare("SELECT latest FROM pages WHERE id=? AND deleted_at IS NULL")
		.bind(pageId)
		.first<number>("latest");
	const old = await getVersion(c, pageId, n);
	if (!old || !latest) throw missing();
	return publish(c, actor, {
		pageId,
		baseVersion: latest,
		files: old.files,
		meta: { entry: old.entry, message: `Restored version ${n}` },
		restoredFrom: n,
	});
}
export async function updatePage(
	c: Ctx,
	actor: Actor,
	pageId: string,
	patch: { title?: string; tags?: string[]; pinned?: boolean },
): Promise<void> {
	requirePermission(actor, "publish");
	if (patch.title !== undefined && !patch.title.trim()) throw new HttpError(400, "Enter a page title.");
	const [row] = await c.db.batch<{ latest: number }>([
		c.db
			.prepare(
				"UPDATE pages SET title=coalesce(?,title),tags=coalesce(?,tags),pinned=coalesce(?,pinned),updated_at=? WHERE id=? AND deleted_at IS NULL RETURNING latest",
			)
			.bind(
				patch.title ? truncate(patch.title, 160) : null,
				patch.tags ? JSON.stringify(normTags(patch.tags)) : null,
				patch.pinned === undefined ? null : Number(patch.pinned),
				Date.now(),
				pageId,
			),
		c.db
			.prepare(
				"UPDATE page_search SET (title,tags)=(SELECT title,(SELECT coalesce(group_concat(value,' '),'') FROM json_each(p.tags)) FROM pages p WHERE id=?) WHERE page_id=?",
			)
			.bind(pageId, pageId),
	]);
	if (!row.results.length) throw missing();
	broadcast(c, { type: "page", pageId, version: row.results[0].latest });
}
const trashDays = 30;
const purgeCutoff = () => Date.now() - trashDays * 86400000;
async function setTrash(c: Ctx, actor: Actor, pageId: string, trash: boolean) {
	requirePermission(actor, "delete");
	const version = await c.db
		// A page past its 30 days may already be losing files, so it can no longer be recovered.
		.prepare("UPDATE pages SET deleted_at=? WHERE id=? AND coalesce(deleted_at,?)>=? RETURNING latest")
		.bind(trash ? Date.now() : null, pageId, Date.now(), purgeCutoff())
		.first<number>("latest");
	if (!version) throw missing();
	broadcast(c, trash ? { type: "page-deleted", pageId } : { type: "page", pageId, version });
}
export async function trashPage(c: Ctx, actor: Actor, pageId: string): Promise<void> {
	return setTrash(c, actor, pageId, true);
}
export async function recoverPage(c: Ctx, actor: Actor, pageId: string): Promise<void> {
	return setTrash(c, actor, pageId, false);
}
async function deletePrefix(c: Ctx, prefix: string) {
	let cursor: string | undefined;
	do {
		const list = await c.files.list({ prefix, cursor });
		if (list.objects.length) await c.files.delete(list.objects.map((o) => o.key));
		cursor = list.truncated ? list.cursor : undefined;
	} while (cursor);
}
/** Files go first, so a storage failure leaves the page for the next run instead of orphaned files. */
export async function purgeTrash(c: Ctx): Promise<void> {
	const pages = await c.db
		.prepare("SELECT id FROM pages WHERE deleted_at<? LIMIT 10")
		.bind(purgeCutoff())
		.all<{ id: string }>();
	for (const { id } of pages.results) {
		await deletePrefix(c, `files/${id}/`);
		await deletePrefix(c, `previews/${id}/`);
		await c.db.batch([
			c.db.prepare("DELETE FROM page_search WHERE page_id=?").bind(id),
			c.db.prepare("DELETE FROM pages WHERE id=?").bind(id),
		]);
	}
}
