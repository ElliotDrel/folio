// What happened while the owner was away. Owner: backend-sharing.
import type { Activity } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";

/** Newest 50. */
export async function listActivity(_c: Ctx): Promise<Activity[]> {
	throw new Error("not built yet");
}
export async function markActivitySeen(_c: Ctx): Promise<void> {
	throw new Error("not built yet");
}
