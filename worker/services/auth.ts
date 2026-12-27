import type { Me, PasskeyInfo } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";
import {
	b64url,
	HttpError,
	hashSecret,
	hmac,
	json,
	newID,
	randomBytes,
	safeEqual,
	str,
	truncate,
} from "../lib/util.ts";
import { assert, decodeField, register, WebAuthnError } from "../lib/webauthn.ts";
import { limitAttempts } from "./ratelimit.ts";

const ttl = 30 * 86400;
const secure = (c: Ctx) => c.publicUrl.startsWith("https:");
const cookieName = (c: Ctx) => `${secure(c) ? "__Host-" : ""}folio_session`;
function cookie(c: Ctx, value: string) {
	return `${cookieName(c)}=${value}; Path=/; Max-Age=${value ? ttl : 0}; HttpOnly${secure(c) ? "; Secure" : ""}; SameSite=Lax`;
}
function session(c: Ctx) {
	const prefix = `${cookieName(c)}=`;
	return (c.req.headers.get("Cookie") ?? "")
		.split(";")
		.map((v) => v.trim())
		.find((v) => v.startsWith(prefix))
		?.slice(prefix.length);
}
export async function hasSession(c: Ctx): Promise<boolean> {
	const id = session(c);
	return (
		!!id &&
		!!(await c.db
			.prepare("SELECT 1 FROM sessions WHERE hash=? AND expires_at>?")
			.bind(await hashSecret(id), Date.now())
			.first())
	);
}
export async function me(c: Ctx, signedIn = hasSession(c)): Promise<Me> {
	return { signedIn: await signedIn, needsSetup: !(await c.db.prepare("SELECT 1 FROM passkeys LIMIT 1").first()) };
}
async function start(c: Ctx, key: string | null) {
	const sid = b64url(randomBytes(32));
	await c.db
		.prepare("INSERT INTO sessions(hash,passkey_id,expires_at) VALUES (?,?,?)")
		.bind(await hashSecret(sid), key, Date.now() + ttl * 1000)
		.run();
	return json(200, await me(c, Promise.resolve(true)), { "Set-Cookie": cookie(c, sid) });
}
export async function setup(c: Ctx, token: string) {
	await limitAttempts(c, "setup");
	const secret = c.env.SETUP_TOKEN?.trim();
	if (!secret || secret.length < 16) throw new HttpError(409, "Configure a SETUP_TOKEN of at least 16 characters.");
	if (!(await safeEqual(token.trim(), secret))) throw new HttpError(401, "Incorrect setup or recovery code.");
	return start(c, null);
}
export async function logout(c: Ctx) {
	await c.db
		.prepare("DELETE FROM sessions WHERE hash=?")
		.bind(await hashSecret(session(c) ?? ""))
		.run();
	return json(200, await me(c, Promise.resolve(false)), { "Set-Cookie": cookie(c, "") });
}
export async function passkeys(c: Ctx) {
	return (
		await c.db.prepare("SELECT id,name,created_at AS createdAt FROM passkeys ORDER BY created_at").all<PasskeyInfo>()
	).results;
}
export async function removePasskey(c: Ctx, id: string) {
	const result = await c.db
		.prepare("DELETE FROM passkeys WHERE id=? AND (SELECT count(*) FROM passkeys)>1")
		.bind(id)
		.run();
	if (!result.meta.changes) throw new HttpError(409, "Passkey missing or last remaining. Add another passkey first.");
	return passkeys(c);
}

type Ceremony = "login" | "register";
function rp(c: Ctx) {
	return { id: new URL(c.publicUrl).hostname, origin: c.publicUrl };
}
export async function begin(c: Ctx, kind: Ceremony) {
	if (kind === "login") await limitAttempts(c, "login");
	const challengeId = newID(16),
		challenge = b64url(randomBytes(32));
	await c.db
		.prepare("INSERT INTO challenges(id,kind,value,expires_at) VALUES (?,?,?,?)")
		.bind(challengeId, kind, challenge, Date.now() + 300000)
		.run();
	const credentials = (await passkeys(c)).map(({ id }) => ({ type: "public-key", id }));
	if (kind === "login")
		return { challengeId, challenge, rpId: rp(c).id, userVerification: "required", allowCredentials: credentials };
	return {
		challengeId,
		challenge,
		rp: { id: rp(c).id, name: "Folio" },
		user: {
			id: b64url((await hmac(await c.signKey(), "webauthn-user")).subarray(0, 16)),
			name: "owner",
			displayName: "Folio owner",
		},
		pubKeyCredParams: [{ type: "public-key", alg: -7 }],
		excludeCredentials: credentials,
		authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
		attestation: "none",
	};
}

export async function finish(c: Ctx, kind: Ceremony, body: Record<string, unknown>) {
	const ch = await c.db
		.prepare("DELETE FROM challenges WHERE id=? AND kind=? AND expires_at>? RETURNING value")
		.bind(str(body, "challengeId"), kind, Date.now())
		.first<string>("value");
	if (!ch) throw new HttpError(400, "Challenge expired. Try again.");
	const id = str(body, "credentialId") || str(body, "id");
	const data =
		typeof body.response === "object" && body.response !== null ? (body.response as Record<string, unknown>) : body;
	try {
		const auth = decodeField(data.authenticatorData),
			client = decodeField(data.clientDataJSON);
		decodeField(id);
		if (kind === "register") {
			const cred = await register(rp(c), ch, id, auth, client);
			const result = await c.db
				.prepare("INSERT OR IGNORE INTO passkeys(id,name,x,y,sign_count,created_at) VALUES (?,?,?,?,?,?)")
				.bind(
					id,
					truncate(str(body, "name"), 60) || "Passkey",
					b64url(cred.x),
					b64url(cred.y),
					cred.signCount,
					Date.now(),
				)
				.run();
			if (!result.meta.changes) throw new HttpError(409, "Passkey already registered.");
			return json(200, await passkeys(c));
		}
		const row = await c.db
			.prepare("SELECT x,y,sign_count FROM passkeys WHERE id=?")
			.bind(id)
			.first<{ x: string; y: string; sign_count: number }>();
		if (!row) throw new HttpError(401, "Unknown passkey.");
		const count = await assert(
			rp(c),
			{ id, x: decodeField(row.x), y: decodeField(row.y), signCount: row.sign_count },
			ch,
			auth,
			client,
			decodeField(data.signature),
		);
		const result = await c.db
			.prepare("UPDATE passkeys SET sign_count=? WHERE id=? AND sign_count=? AND x=? AND y=?")
			.bind(count, id, row.sign_count, row.x, row.y)
			.run();
		if (!result.meta.changes) throw new HttpError(401, "Passkey changed. Try again.");
		return start(c, id);
	} catch (e) {
		if (e instanceof WebAuthnError)
			throw new HttpError(kind === "login" ? 401 : 400, "Could not verify passkey. Try again.");
		throw e;
	}
}
