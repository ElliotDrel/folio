import { z } from "zod";
import type { ScanFinding, ShareInfo, ShareInput } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import { HttpError, newID } from "../lib/util.ts";
import { passwordHash } from "./access.ts";
import { inspectVersion } from "./checks.ts";
import { requirePermission } from "./connections.ts";
import { broadcast } from "./live.ts";
import { scanFiles, scanText } from "./scan.ts";
import { getSettings } from "./settings.ts";

export class ShareBlockedError extends Error {
	constructor(readonly findings: ScanFinding[]) {
		super("This page may contain private details. Check the findings before making it public.");
	}
}

interface Row {
	id: string;
	title: string;
	page_id: string;
	version: number;
	name: string;
	google: number;
	expires_at: number | null;
	off_at: number | null;
	password_hash: string;
	views: number;
	visitors: number;
	last_viewed_at: number | null;
	created_by: string;
	created_at: number;
	updated_at: number;
}
function info(c: Ctx, s: Row): ShareInfo {
	return {
		id: s.id,
		url: `${c.publicUrl}/s/${s.id}`,
		pageId: s.page_id,
		version: s.version,
		name: s.name,
		state: s.off_at !== null ? "off" : s.expires_at !== null && s.expires_at <= Date.now() ? "expired" : "live",
		google: !!s.google && !s.password_hash,
		expiresAt: s.expires_at,
		hasPassword: !!s.password_hash,
		views: s.views,
		visitors: s.visitors,
		lastViewedAt: s.last_viewed_at,
		createdBy: s.created_by,
		createdAt: s.created_at,
	};
}

export async function listShares(c: Ctx, pageId: string): Promise<ShareInfo[]> {
	return (
		await c.db.prepare("SELECT * FROM shares WHERE page_id=? ORDER BY created_at,rowid").bind(pageId).all<Row>()
	).results.map((s) => info(c, s));
}

const schema = z
	.strictObject({
		version: z.union([z.int().positive(), z.literal("latest")]),
		name: z.string().trim().max(200),
		google: z.boolean(),
		expiresAt: z.int().nullable(),
		password: z.string().min(1).max(512).nullable(),
		on: z.boolean(),
		acceptFindings: z.boolean(),
	})
	.partial();

export async function createShare(c: Ctx, actor: Actor, pageId: string, input: ShareInput): Promise<ShareInfo> {
	requirePermission(actor, "share");
	return save(c, actor, pageId, input);
}
export async function updateShare(c: Ctx, actor: Actor, shareId: string, input: ShareInput): Promise<ShareInfo> {
	requirePermission(actor, "share");
	const old = await c.db.prepare("SELECT * FROM shares WHERE id=?").bind(shareId).first<Row>();
	if (!old) throw new HttpError(404, "Check the share id.");
	return save(c, actor, old.page_id, input, old);
}

async function save(c: Ctx, actor: Actor, pageId: string, input: ShareInput, old?: Row) {
	const parsed = schema.safeParse(input);
	if (!parsed.success) throw new HttpError(400, "Check the share options. Use null to remove a password or expiry.");
	const patch = parsed.data;
	const target = patch.version ?? old?.version ?? "latest";
	const version = await c.db
		.prepare(`SELECT n,files,title FROM versions JOIN pages ON pages.id=page_id
 WHERE page_id=? AND deleted_at IS NULL AND n=coalesce(?,latest)`)
		.bind(pageId, target === "latest" ? null : target)
		.first<{ n: number; files: string; title: string }>();
	if (!version) throw new HttpError(404, "Check the page and version or recover it from the trash.");
	const defaults = await getSettings(c);
	const on = patch.on ?? old?.off_at == null;
	const expiry =
		patch.expiresAt !== undefined
			? patch.expiresAt
			: old
				? old.expires_at
				: defaults.shareExpiresDays
					? Date.now() + defaults.shareExpiresDays * 86400000
					: null;
	const moved = version.n !== old?.version;
	// Naming a version also refreshes the title. Other changes keep the one visitors already see.
	const title = patch.version || !old ? version.title : old.title;
	if (moved || title !== old?.title) {
		const findings = [...scanText("title", title), ...(await scanFiles(c, JSON.parse(version.files)))];
		if (findings.length && !patch.acceptFindings) throw new ShareBlockedError(findings);
	}
	const hash =
		patch.password === undefined
			? (old?.password_hash ?? "")
			: patch.password === null
				? ""
				: await passwordHash(patch.password);
	const google = !hash && (patch.google ?? (old ? !!old.google : defaults.shareGoogle));

	const now = Date.now();
	if (on && expiry !== null && expiry <= now && (!old || patch.on || patch.expiresAt !== undefined))
		throw new HttpError(400, "Set a future expiry or use null for no expiry.");
	const values = [
		version.n,
		title,
		patch.name ?? old?.name ?? "",
		Number(google),
		expiry,
		on ? null : (old?.off_at ?? now),
		hash,
		Math.max(now, (old?.updated_at ?? 0) + 1),
	];
	// Compare the revision so a stale edit cannot undo a concurrent revocation.
	const stmt = old
		? c.db
				.prepare(`UPDATE shares SET version=?,title=?,name=?,google=?,expires_at=?,off_at=?,password_hash=?,updated_at=?
 WHERE id=? AND updated_at=? RETURNING *`)
				.bind(...values, old.id, old.updated_at)
		: c.db
				.prepare(`INSERT INTO shares(version,title,name,google,expires_at,off_at,password_hash,updated_at,id,page_id,created_by,created_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`)
				.bind(...values, newID(8).slice(0, 12), pageId, actor.name, now);
	const row = await stmt.first<Row>();
	if (!row) throw new HttpError(409, "The link changed. Reload before editing.");
	broadcast(c, { type: "shares", pageId });
	if (on && !hash && (moved || old?.password_hash || old?.off_at != null))
		c.waitUntil(inspectVersion(c, pageId, version.n));
	return info(c, row);
}

interface PublicRow extends Row {
	deleted_at: number | null;
	entry: string;
	markdown: string;
}
export async function resolveShare(c: Ctx, id: string) {
	const row = await c.db
		.prepare(`SELECT s.*,p.deleted_at,v.entry,v.markdown FROM shares s
 JOIN pages p ON p.id=s.page_id JOIN versions v ON v.page_id=p.id AND v.n=s.version WHERE s.id=?`)
		.bind(id)
		.first<PublicRow>();
	if (!row) return { reason: "not-found" as const };
	const state = info(c, row).state;
	if (row.deleted_at !== null || state === "off") return { reason: "off" as const };
	if (state === "expired") return { reason: "expired" as const };
	return { row };
}

export async function visibleShares(c: Ctx) {
	return (
		await c.db
			.prepare(`SELECT s.id FROM shares s JOIN pages p ON p.id=s.page_id JOIN versions v ON v.page_id=p.id AND v.n=s.version
 WHERE p.deleted_at IS NULL AND s.off_at IS NULL AND (s.expires_at IS NULL OR s.expires_at>?) AND s.google=1 AND s.password_hash='' ORDER BY s.id`)
			.bind(Date.now())
			.all<{ id: string }>()
	).results;
}
