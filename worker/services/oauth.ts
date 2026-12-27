import { AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import type { ConsentRequest } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import { bool, HttpError, json, newID, str, truncate } from "../lib/util.ts";

function consentError(e: unknown): never {
	if (e instanceof AuthorizationError) throw new HttpError(400, e.description);
	if (e instanceof CimdFetchError) throw new HttpError(400, "Could not verify this client.");
	throw e;
}
export async function consentRequest(c: Ctx) {
	const oauth = c.env.OAUTH_PROVIDER;
	try {
		const request = await oauth.parseAuthRequest(new Request(`${c.publicUrl}/authorize${c.url.search}`));
		if (request.codeChallengeMethod !== "S256" || !request.codeChallenge?.match(/^[A-Za-z0-9_-]{43}$/))
			throw new HttpError(400, "Use PKCE with S256.");
		const { clientName, clientDomain, redirectHost } = await oauth.describeConsent(request);
		const { handle, headers } = await oauth.beginConsent(request);
		return json(
			200,
			{
				handle,
				clientName: clientDomain ? `${clientName} (${clientDomain})` : clientName,
				redirectHost,
			} satisfies ConsentRequest,
			{ "Set-Cookie": headers.get("Set-Cookie")! },
		);
	} catch (e) {
		consentError(e);
	}
}

export async function consentDecision(c: Ctx, body: Record<string, unknown>) {
	const oauth = c.env.OAUTH_PROVIDER;
	const handle = str(body, "handle");
	try {
		if (!bool(body, "approve")) {
			const denied = await oauth.denyConsent(c.req, handle);
			return json(200, { redirect: denied.redirectTo }, { "Set-Cookie": denied.headers.get("Set-Cookie")! });
		}
		const flags = ["canPublish", "canShare", "canDelete"].map((key) => Number(bool(body, key) ?? false));
		const { request, headers } = await oauth.approveConsent(c.req, handle);
		const { clientName } = await oauth.describeConsent(request);
		const connectionId = newID(16);
		const { redirectTo } = await oauth.completeAuthorization({
			request,
			userId: "owner",
			scope: request.scope,
			metadata: { connectionId },
			props: { connectionId },
			revokeExistingGrants: false,
		});
		// Provider 1.5 returns only the redirect. Its generated code is userId:grantId:secret.
		const code = new URL(redirectTo).searchParams.get("code");
		const grant = code?.match(/^owner:([^:]+):[^:]+$/)?.[1];
		if (!grant) throw new Error("Unexpected authorization code format");
		try {
			await c.db
				.prepare(
					"INSERT INTO connections(id,name,client_id,grant_id,can_publish,can_share,can_delete,created_at) VALUES (?,?,?,?,?,?,?,?)",
				)
				.bind(connectionId, truncate(clientName, 80) || "MCP client", request.clientId, grant, ...flags, Date.now())
				.run();
		} catch (e) {
			await oauth.revokeGrant(grant, "owner");
			throw e;
		}
		return json(200, { redirect: redirectTo }, headers);
	} catch (e) {
		consentError(e);
	}
}
