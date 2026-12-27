import type { Ctx } from "../ctx.ts";
import { HttpError, hashSecret } from "../lib/util.ts";

// Reserve attempts before verification. Parallel requests must never share the last slot.
export async function limitAttempts(c: Ctx, kind: "setup" | "login") {
	const now = Date.now();
	const window = kind === "setup" ? 900000 : 60000;
	const reserve = (key: string, max: number) =>
		c.db
			.prepare(`
 INSERT INTO failures(key,count,first_at,locked_until) VALUES (?1,1,?2,0)
 ON CONFLICT(key) DO UPDATE SET
 count=CASE WHEN first_at<=?2-?3 THEN 1 ELSE count+1 END,
 first_at=CASE WHEN first_at<=?2-?3 THEN ?2 ELSE first_at END,
 locked_until=CASE WHEN first_at>?2-?3 AND count+1>=?4 THEN ?2+?3 ELSE 0 END
 WHERE locked_until<=?2 RETURNING count`)
			.bind(key, now, window, max)
			.first<{ count: number }>();
	const mine = await reserve(`${kind}:${await hashSecret(c.ip)}`, kind === "setup" ? 5 : 20);
	if (!mine || (kind === "setup" && !(await reserve("setup:global", 50))))
		throw new HttpError(429, "Too many attempts. Try again later.");
}
