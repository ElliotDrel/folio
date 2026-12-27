import type { Ctx } from "./ctx.ts";

export type Params = Record<string, string>;
export type Handler = (c: Ctx, p: Params) => Promise<Response> | Response;
/** "session": the signed-in owner. Changing methods also need a same-origin Origin header. */
export type Guard = "session" | "public";

export interface Route {
	method: string;
	/** Path with {name} segments. A last segment of {name*} matches the rest of the path. */
	path: string;
	guard: Guard;
	handler: Handler;
}

export function matchRoute(routes: Route[], method: string, pathname: string): { route: Route; params: Params } | null {
	const segs = pathname.split("/").slice(1);
	const verb = method === "HEAD" ? "GET" : method;
	for (const route of routes) {
		if (route.method !== verb) continue;
		const want = route.path.split("/").slice(1);
		const rest = want[want.length - 1]?.endsWith("*}");
		if (rest ? segs.length < want.length : segs.length !== want.length) continue;
		const params: Params = {};
		const ok = want.every((w, i) => {
			if (!w.startsWith("{")) return w === segs[i];
			const raw = w.endsWith("*}") ? segs.slice(i).join("/") : (segs[i] ?? "");
			try {
				params[w.replace(/[{}*]/g, "")] = decodeURIComponent(raw);
			} catch {
				return false;
			}
			return raw !== "" || w.endsWith("*}");
		});
		if (ok) return { route, params };
	}
	return null;
}
