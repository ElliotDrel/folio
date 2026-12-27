import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { b64url, randomBytes, unb64url } from "./lib/util.ts";

export type AppEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };
export type { AuthRequest };

/** Who is making a request. Services take it instead of reading headers themselves. */
export type Actor =
	| { kind: "owner"; name: "You" }
	| {
			kind: "agent";
			/** Connection name, for example "Claude Code". */
			name: string;
			connectionId: string;
			canPublish: boolean;
			canShare: boolean;
			canDelete: boolean;
	  };

export const OWNER: Actor = { kind: "owner", name: "You" };

export interface Ctx {
	env: AppEnv;
	db: D1Database;
	files: R2Bucket;
	req: Request;
	url: URL;
	/** https://folio.elliotdrel.com, no trailing slash. */
	publicUrl: string;
	/** https://folio-content.elliotdrel.com, no trailing slash. */
	contentUrl: string;
	ip: string;
	waitUntil(p: Promise<unknown>): void;
	/** HMAC key for signed URLs, unlock grants and visitor hashes. Created once in D1. */
	signKey(): Promise<Uint8Array>;
}

let signKeyCache: { db: D1Database; key: Promise<Uint8Array> } | null = null;

function loadSignKey(db: D1Database): Promise<Uint8Array> {
	if (signKeyCache?.db === db) return signKeyCache.key;
	const key = (async () => {
		await db
			.prepare("INSERT OR IGNORE INTO kv (k, v) VALUES ('signing_key', ?)")
			.bind(b64url(randomBytes(32)))
			.run();
		const row = await db.prepare("SELECT v FROM kv WHERE k = 'signing_key'").first<{ v: string }>();
		const raw = row ? unb64url(row.v) : null;
		if (!raw || raw.length < 32) throw new Error("signing key missing");
		return raw;
	})();
	key.catch(() => {
		if (signKeyCache?.key === key) signKeyCache = null;
	});
	signKeyCache = { db, key };
	return key;
}

export function newCtx(req: Request, env: Env, exec: ExecutionContext): Ctx {
	return {
		env: env as AppEnv,
		db: env.DB,
		files: env.FILES,
		req,
		url: new URL(req.url),
		publicUrl: env.PUBLIC_URL,
		contentUrl: env.CONTENT_URL,
		ip: req.headers.get("CF-Connecting-IP") ?? "unknown",
		waitUntil: (p) => exec.waitUntil(p.catch((e) => console.error("background task:", String(e)))),
		signKey: () => loadSignKey(env.DB),
	};
}
