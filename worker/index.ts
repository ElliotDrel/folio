import { newCtx } from "./ctx.ts";

export { LiveRoom } from "./services/live.ts";

export default {
	async fetch(req, env, exec) {
		const c = newCtx(req, env, exec);
		return new Response(`Folio is being built (${c.url.host})`, { headers: { "X-Robots-Tag": "noindex" } });
	},
	async scheduled() {},
} satisfies ExportedHandler<Env>;
