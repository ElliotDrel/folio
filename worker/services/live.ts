// Instant updates: one Durable Object holds the owner's open tabs. Owner: backend-core.
import { DurableObject } from "cloudflare:workers";
import type { LiveEvent } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";

export class LiveRoom extends DurableObject<Env> {}

/** Tells every open tab. Runs in waitUntil and never throws. */
export function broadcast(_c: Ctx, _event: LiveEvent): void {}

/** Upgrades GET /api/live. */
export async function connectLive(_c: Ctx): Promise<Response> {
	throw new Error("not built yet");
}
