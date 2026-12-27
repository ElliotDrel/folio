// Owner settings, stored as JSON under kv 'settings'. Owner: backend-sharing.
import type { Settings } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";

export const DEFAULT_SETTINGS: Settings = { shareGoogle: true, shareExpiresDays: null, shareAlert: true };

export async function getSettings(_c: Ctx): Promise<Settings> {
	throw new Error("not built yet");
}
export async function updateSettings(_c: Ctx, _patch: Partial<Settings>): Promise<Settings> {
	throw new Error("not built yet");
}
