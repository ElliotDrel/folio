import { bool, json, optStr, readJSON, str } from "../lib/util.ts";
import type { Guard, Handler, Route } from "../router.ts";
import * as auth from "../services/auth.ts";
import { changeConnection, disconnect, listConnections } from "../services/connections.ts";
import { consentDecision, consentRequest } from "../services/oauth.ts";

function route(method: string, path: string, handler: Handler, guard: Guard = "session"): Route {
	return { method, path: `/api/${path}`, guard, handler };
}
export const authRoutes: Route[] = [
	route("GET", "me", async (c) => json(200, await auth.me(c)), "public"),
	route("POST", "auth/setup", async (c) => auth.setup(c, str(await readJSON(c.req), "token")), "public"),
	route("POST", "auth/login/begin", async (c) => json(200, await auth.begin(c, "login")), "public"),
	route("POST", "auth/login/finish", async (c) => auth.finish(c, "login", await readJSON(c.req)), "public"),
	route("POST", "auth/logout", auth.logout),
	route("GET", "passkeys", async (c) => json(200, await auth.passkeys(c))),
	route("POST", "passkeys/begin", async (c) => json(200, await auth.begin(c, "register"))),
	route("POST", "passkeys/finish", async (c) => auth.finish(c, "register", await readJSON(c.req))),
	route("DELETE", "passkeys/{id}", async (c, p) => json(200, await auth.removePasskey(c, p.id))),
	route("GET", "connections", async (c) => json(200, await listConnections(c))),
	route("PATCH", "connections/{id}", async (c, p) => {
		const b = await readJSON(c.req);
		return json(
			200,
			await changeConnection(c, p.id, {
				name: optStr(b, "name"),
				canPublish: bool(b, "canPublish"),
				canShare: bool(b, "canShare"),
				canDelete: bool(b, "canDelete"),
			}),
		);
	}),
	route("DELETE", "connections/{id}", async (c, p) => json(200, await disconnect(c, p.id))),
	route("GET", "oauth/request", consentRequest),
	route("POST", "oauth/decision", async (c) => consentDecision(c, await readJSON(c.req))),
];
