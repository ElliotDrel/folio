import { OWNER } from "../ctx.ts";
import { json, readJSON } from "../lib/util.ts";
import type { Route } from "../router.ts";
import { listActivity, markActivitySeen } from "../services/activity.ts";
import { getSettings, updateSettings } from "../services/settings.ts";
import { createShare, ShareBlockedError, updateShare } from "../services/shares.ts";

async function edit(result: Promise<unknown>) {
	try {
		return json(200, await result);
	} catch (error) {
		if (error instanceof ShareBlockedError) return json(409, { error: error.message, findings: error.findings });
		throw error;
	}
}
export const shareRoutes: Route[] = [
	{
		method: "POST",
		path: "/api/pages/{id}/shares",
		guard: "session",
		handler: async (c, p) => edit(createShare(c, OWNER, p.id, await readJSON(c.req))),
	},
	{
		method: "PATCH",
		path: "/api/shares/{id}",
		guard: "session",
		handler: async (c, p) => edit(updateShare(c, OWNER, p.id, await readJSON(c.req))),
	},
	{ method: "GET", path: "/api/settings", guard: "session", handler: async (c) => json(200, await getSettings(c)) },
	{
		method: "PATCH",
		path: "/api/settings",
		guard: "session",
		handler: async (c) => json(200, await updateSettings(c, await readJSON(c.req))),
	},
	{ method: "GET", path: "/api/activity", guard: "session", handler: async (c) => json(200, await listActivity(c)) },
	{
		method: "POST",
		path: "/api/activity/seen",
		guard: "session",
		handler: async (c) => {
			await markActivitySeen(c);
			return json(200, { ok: true });
		},
	},
];
