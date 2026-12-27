import type { Ctx } from "../ctx.ts";
import { b64url, enc, hmac, randomBytes, safeEqual, unb64url } from "../lib/util.ts";

export interface LinkAccess {
	id: string;
	version: number;
	password_hash: string;
}
export async function sign(c: Ctx, message: string) {
	return b64url(await hmac(await c.signKey(), message));
}
export async function passwordHash(password: string, salt = randomBytes(16)) {
	const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 10000 }, key, 256);
	return `${b64url(salt)}.${b64url(new Uint8Array(bits))}`;
}
export async function verifyPassword(password: string, stored: string) {
	const salt = unb64url(stored.split(".")[0]);
	return !!salt && safeEqual(stored, await passwordHash(password, salt));
}
export async function grantFor(c: Ctx, s: LinkAccess, expires = Date.now() + 7200000) {
	const payload = `${s.id}.${expires}`;
	return `${payload}.${await sign(c, ["grant", payload, s.version, s.password_hash].join("|"))}`;
}
export async function validGrant(c: Ctx, s: LinkAccess, grant: string) {
	const expiry = Number(grant.split(".")[1]);
	return !!s.password_hash && expiry > Date.now() && safeEqual(grant, await grantFor(c, s, expiry));
}

const windowMs = 15 * 60000;
export async function limited(c: Ctx, ...keys: string[]) {
	return !!(await c.db
		.prepare("SELECT 1 FROM failures WHERE key IN (?,?) AND locked_until>?")
		.bind(keys[0], keys[1] ?? keys[0], Date.now())
		.first());
}
/**
 * Takes one attempt before the password is checked, so parallel guesses cannot share the last one.
 * false when either limit is used up.
 */
export async function takeAttempt(c: Ctx, limits: [string, number][]) {
	const now = Date.now();
	const rows = await c.db.batch<{ count: number }>(
		limits.map(([key]) =>
			c.db
				.prepare(`INSERT INTO failures(key,count,first_at) VALUES (?1,1,?2)
 ON CONFLICT(key) DO UPDATE SET count=CASE WHEN first_at<=?3 THEN 1 ELSE count+1 END,
 first_at=CASE WHEN first_at<=?3 THEN ?2 ELSE first_at END RETURNING count`)
				.bind(key, now, now - windowMs),
		),
	);
	return rows.every((r, i) => r.results[0].count <= limits[i][1]);
}
export async function clearAttempts(c: Ctx, key: string) {
	await c.db.prepare("DELETE FROM failures WHERE key=?").bind(key).run();
}
export async function failed(c: Ctx, limits: [string, number][]) {
	const now = Date.now();
	await c.db.batch(
		limits.map(([key, max]) =>
			c.db
				.prepare(`INSERT INTO failures(key,count,first_at) VALUES (?1,1,?2)
 ON CONFLICT(key) DO UPDATE SET count=CASE WHEN first_at<=?3 THEN 1 ELSE count+1 END,
 first_at=CASE WHEN first_at<=?3 THEN ?2 ELSE first_at END,
 locked_until=CASE WHEN first_at>?3 AND count+1>=?4 THEN ?5 ELSE locked_until END`)
				.bind(key, now, now - windowMs, max, now + windowMs),
		),
	);
}
