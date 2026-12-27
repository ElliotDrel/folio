import { z } from "zod";
import type { Settings } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import { HttpError } from "../lib/util.ts";

export const DEFAULT_SETTINGS: Settings = { shareGoogle: true, shareExpiresDays: null, shareAlert: true };
const schema = z
	.strictObject({
		shareGoogle: z.boolean(),
		shareExpiresDays: z.int().positive().max(36500).nullable(),
		shareAlert: z.boolean(),
	})
	.partial();

export async function getSettings(c: Ctx): Promise<Settings> {
	const data = await c.db.prepare("SELECT v FROM kv WHERE k='settings'").first<string>("v");
	return { ...DEFAULT_SETTINGS, ...JSON.parse(data ?? "{}") };
}

export async function updateSettings(c: Ctx, patch: Partial<Settings>): Promise<Settings> {
	const parsed = schema.safeParse(patch);
	if (!parsed.success) throw new HttpError(400, "Use boolean defaults and a positive whole number of days or null.");
	// JSON merge patch removes null fields, falling back to the null expiry default.
	const data = await c.db
		.prepare(
			"INSERT INTO kv(k,v) VALUES ('settings',?) ON CONFLICT(k) DO UPDATE SET v=json_patch(v,excluded.v) RETURNING v",
		)
		.bind(JSON.stringify(parsed.data))
		.first<string>("v");
	return { ...DEFAULT_SETTINGS, ...JSON.parse(data ?? "{}") };
}
