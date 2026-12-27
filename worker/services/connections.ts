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

export async function listConnections(_c: Ctx): Promise<Connection[]> {
	throw new Error("not built yet");
}
