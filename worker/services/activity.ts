import type { Activity } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";

export async function listActivity(c: Ctx): Promise<Activity[]> {
	const rows = await c.db
		.prepare(`SELECT a.id,a.kind,a.page_id AS pageId,coalesce(p.title,'Deleted page') AS pageTitle,
 a.share_id AS shareId,a.detail,a.created_at AS createdAt,a.seen_at IS NOT NULL AS seen
 FROM activity a LEFT JOIN pages p ON p.id=a.page_id ORDER BY a.created_at DESC,a.rowid DESC LIMIT 50`)
		.all<Activity>();
	return rows.results.map((row) => ({ ...row, seen: !!row.seen }));
}
export async function markActivitySeen(c: Ctx): Promise<void> {
	await c.db.prepare("UPDATE activity SET seen_at=? WHERE seen_at IS NULL").bind(Date.now()).run();
}
