import type { Ctx } from "../ctx.ts";
import { type LinkAccess, sign } from "./access.ts";
import { hasSession } from "./auth.ts";

export async function countView(c: Ctx, s: LinkAccess) {
	const ua = c.req.headers.get("User-Agent") ?? "";
	if (
		c.req.headers.get("Origin") !== c.publicUrl ||
		/bot|crawl|spider|preview|facebookexternalhit|whatsapp|embedly|iframely|headless|curl|wget/i.test(ua) ||
		(await hasSession(c))
	)
		return;
	const visitor = await sign(c, `visitor|${s.id}|${c.ip}`);
	const now = Date.now();
	// D1 serializes the batch. Check the previous visit before advancing its timestamp.
	const active = `id=?1 AND version=?5 AND password_hash=?6 AND off_at IS NULL AND (expires_at IS NULL OR expires_at>?3)
 AND EXISTS(SELECT 1 FROM pages WHERE id=shares.page_id AND deleted_at IS NULL)`;
	const params = [s.id, visitor, now, now - 1800000, s.version, s.password_hash];
	await c.db.batch([
		c.db
			.prepare(`UPDATE shares SET views=views+1,last_viewed_at=?3,
 visitors=visitors+NOT EXISTS(SELECT 1 FROM share_visitors WHERE share_id=?1 AND visitor=?2)
 WHERE ${active} AND NOT EXISTS(SELECT 1 FROM share_visitors WHERE share_id=?1 AND visitor=?2 AND last_at>?4)`)
			.bind(...params),
		c.db
			.prepare(`INSERT INTO share_visitors(share_id,visitor,last_at) SELECT id,?2,?3 FROM shares WHERE ${active}
 ON CONFLICT(share_id,visitor) DO UPDATE SET last_at=?3 WHERE last_at<=?4`)
			.bind(...params),
	]);
}
