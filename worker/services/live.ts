import { DurableObject } from "cloudflare:workers";
import type { LiveEvent } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import { HttpError } from "../lib/util.ts";

export class LiveRoom extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
	}
	async fetch(req: Request) {
		if (req.method === "POST") {
			await this.send(await req.json<LiveEvent>());
			return new Response(null, { status: 204 });
		}
		const pair = new WebSocketPair();
		this.ctx.acceptWebSocket(pair[1]);
		pair[1].send(JSON.stringify({ type: "welcome" }));
		return new Response(null, { status: 101, webSocket: pair[0] });
	}
	async send(event: LiveEvent) {
		const data = JSON.stringify(event);
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.send(data);
			} catch {
				/* A tab closed during delivery. */
			}
		}
	}
	webSocketMessage() {}
}
export function background(c: Ctx, run: () => Promise<unknown>) {
	try {
		c.waitUntil(
			Promise.resolve()
				.then(run)
				.catch((e) => console.error("Background task failed", String(e))),
		);
	} catch {
		/* The request already ended. */
	}
}
export function broadcast(c: Ctx, event: LiveEvent): void {
	background(c, () =>
		c.env.LIVE.getByName("owner").fetch("https://room/broadcast", { method: "POST", body: JSON.stringify(event) }),
	);
}
export async function connectLive(c: Ctx): Promise<Response> {
	if (c.req.headers.get("Origin") !== c.publicUrl) throw new HttpError(403, "Open live updates from Folio.");
	if (c.req.headers.get("Upgrade")?.toLowerCase() !== "websocket")
		throw new HttpError(426, "Use a WebSocket connection.");
	return c.env.LIVE.getByName("owner").fetch(c.req);
}
