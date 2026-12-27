// Apps connected over MCP and their permissions. Owner: backend-auth-mcp.
import type { Connection } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import { HttpError } from "../lib/util.ts";

export type Permission = "publish" | "share" | "delete";

/** Throws 403 with a message the agent can relay. The owner may do everything. */
export function requirePermission(actor: Actor, permission: Permission): void {
	if (actor.kind === "owner") return;
	const ok = { publish: actor.canPublish, share: actor.canShare, delete: actor.canDelete }[permission];
	if (!ok) {
		throw new HttpError(
			403,
			`${actor.name} is not allowed to ${permission} pages. The owner can allow it in Folio Settings.`,
		);
	}
}
const columns =
	"id,name,can_publish AS canPublish,can_share AS canShare,can_delete AS canDelete,created_at AS createdAt,last_used_at AS lastUsedAt";
function flags(row: Connection) {
	return { canPublish: !!row.canPublish, canShare: !!row.canShare, canDelete: !!row.canDelete };
}
export async function listConnections(c: Ctx): Promise<Connection[]> {
	const { results } = await c.db
		.prepare(`SELECT ${columns} FROM connections WHERE revoked_at IS NULL ORDER BY created_at DESC`)
		.all<Connection>();
	return results.map((row) => ({ ...row, ...flags(row) }));
}
export async function resolveConnection(c: Ctx, id: string): Promise<Actor> {
	const row = await c.db
		.prepare(`SELECT ${columns} FROM connections WHERE id=? AND revoked_at IS NULL`)
		.bind(id)
		.first<Connection>();
	if (!row) throw new HttpError(401, "Connection disconnected. Reconnect to Folio.");
	const now = Date.now();
	if (!row.lastUsedAt || row.lastUsedAt <= now - 60000) {
		c.waitUntil(
			c.db
				.prepare(
					"UPDATE connections SET last_used_at=? WHERE id=? AND (last_used_at IS NULL OR last_used_at<=?) AND revoked_at IS NULL",
				)
				.bind(now, id, now - 60000)
				.run(),
		);
	}
	return { kind: "agent", connectionId: id, name: row.name, ...flags(row) };
}
export async function changeConnection(
	c: Ctx,
	id: string,
	patch: Partial<Pick<Connection, "name" | "canPublish" | "canShare" | "canDelete">>,
) {
	const v = (value?: boolean) => (value === undefined ? null : Number(value));
	const r = await c.db
		.prepare(`UPDATE connections SET name=coalesce(?,name),can_publish=coalesce(?,can_publish),
 can_share=coalesce(?,can_share),can_delete=coalesce(?,can_delete) WHERE id=? AND revoked_at IS NULL`)
		.bind(patch.name?.trim().slice(0, 80) || null, v(patch.canPublish), v(patch.canShare), v(patch.canDelete), id)
		.run();
	if (!r.meta.changes) throw new HttpError(404, "Connection not found.");
	return listConnections(c);
}
export async function disconnect(c: Ctx, id: string) {
	// D1 denies access immediately even while KV revocation propagates.
	const row = await c.db
		.prepare("UPDATE connections SET revoked_at=coalesce(revoked_at,?) WHERE id=? RETURNING grant_id")
		.bind(Date.now(), id)
		.first<{ grant_id: string }>();
	if (!row) throw new HttpError(404, "Connection not found.");
	await c.env.OAUTH_PROVIDER.revokeGrant(row.grant_id, "owner");
	return listConnections(c);
}
