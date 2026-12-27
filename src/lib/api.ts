import type {
	CommentInfo,
	Connection,
	ConsentRequest,
	Me,
	PageDetail,
	PageList,
	PasskeyInfo,
	ScanFinding,
	Settings,
	ShareBlocked,
	ShareInfo,
	ShareInput,
} from "../../shared/types.ts";

export class ApiError extends Error {
	status: number;
	data: unknown;
	constructor(status: number, message: string, data: unknown = null) {
		super(message);
		this.status = status;
		this.data = data;
	}
}

export type Transport = (path: string, init: RequestInit) => Promise<Response>;

let transport: Transport = (path, init) => fetch(path, init);
/** Development only: src/dev swaps in a fake server. */
export function setTransport(t: Transport) {
	transport = t;
}

let onSignedOut = () => {};
export function setSignedOutHandler(fn: () => void) {
	onSignedOut = fn;
}

export function isAbort(e: unknown): boolean {
	return e instanceof DOMException && e.name === "AbortError";
}

export function messageOf(e: unknown): string {
	return e instanceof Error && e.message ? e.message : "Something went wrong. Try again.";
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
	let res: Response;
	try {
		res = await transport(path, {
			method,
			signal,
			headers: body === undefined ? {} : { "Content-Type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch (e) {
		if (isAbort(e)) throw e;
		throw new ApiError(0, "Could not reach Folio. Check your connection and try again.");
	}
	const text = await res.text();
	let data: unknown = null;
	try {
		data = text ? JSON.parse(text) : null;
	} catch {
		// Not JSON: handled below.
	}
	if (!res.ok) {
		if (res.status === 401 && !path.startsWith("/api/auth/")) onSignedOut();
		const said = (data as { error?: unknown } | null)?.error;
		throw new ApiError(
			res.status,
			typeof said === "string" && said ? said : `Folio could not do that (error ${res.status}). Try again.`,
			data,
		);
	}
	if (data === null) throw new ApiError(res.status, "Folio sent back something unexpected. Try again.");
	return data as T;
}

/** The findings when a share was held back by the privacy scan, otherwise null. */
export function blockedFindings(e: unknown): ScanFinding[] | null {
	if (!(e instanceof ApiError) || e.status !== 409) return null;
	const findings = (e.data as Partial<ShareBlocked> | null)?.findings;
	return Array.isArray(findings) && findings.length > 0 ? findings : null;
}

const enc = encodeURIComponent;

export interface ListQuery {
	q: string;
	tag: string;
	filter: "all" | "shared" | "trash";
	cursor?: string | null;
}

export const api = {
	me: () => call<Me>("GET", "/api/me"),
	setup: (token: string) => call<Me>("POST", "/api/auth/setup", { token }),
	loginBegin: () => call<LoginOptions>("POST", "/api/auth/login/begin", {}),
	loginFinish: (body: unknown) => call<Me>("POST", "/api/auth/login/finish", body),
	logout: () => call<Me>("POST", "/api/auth/logout", {}),

	passkeys: (signal?: AbortSignal) => call<PasskeyInfo[]>("GET", "/api/passkeys", undefined, signal),
	passkeyBegin: () => call<RegisterOptions>("POST", "/api/passkeys/begin", {}),
	passkeyFinish: (body: unknown) => call<PasskeyInfo[]>("POST", "/api/passkeys/finish", body),
	passkeyDelete: (id: string) => call<PasskeyInfo[]>("DELETE", `/api/passkeys/${enc(id)}`),

	pages: ({ q, tag, filter, cursor }: ListQuery, signal?: AbortSignal) => {
		const p = new URLSearchParams({ filter });
		if (q) p.set("q", q);
		if (tag) p.set("tag", tag);
		if (cursor) p.set("cursor", cursor);
		return call<PageList>("GET", `/api/pages?${p}`, undefined, signal);
	},
	page: (id: string, signal?: AbortSignal) => call<PageDetail>("GET", `/api/pages/${enc(id)}`, undefined, signal),
	updatePage: (id: string, body: { title?: string; tags?: string[]; pinned?: boolean }) =>
		call<PageDetail>("PATCH", `/api/pages/${enc(id)}`, body),
	deletePage: (id: string) => call<{ ok: boolean }>("DELETE", `/api/pages/${enc(id)}`),
	recoverPage: (id: string) => call<PageDetail>("POST", `/api/pages/${enc(id)}/recover`, {}),
	restoreVersion: (id: string, version: number) =>
		call<PageDetail>("POST", `/api/pages/${enc(id)}/restore`, { version }),
	markdown: (id: string, n: number, signal?: AbortSignal) =>
		call<{ markdown: string; truncated: boolean }>(
			"GET",
			`/api/pages/${enc(id)}/versions/${n}/markdown`,
			undefined,
			signal,
		),

	addComment: (pageId: string, body: { body: string; version: number; quote?: string; parentId?: string }) =>
		call<CommentInfo[]>("POST", `/api/pages/${enc(pageId)}/comments`, body),
	resolveComment: (id: string, resolved: boolean) =>
		call<CommentInfo[]>("PATCH", `/api/comments/${enc(id)}`, { resolved }),
	deleteComment: (id: string) => call<CommentInfo[]>("DELETE", `/api/comments/${enc(id)}`),

	createShare: (pageId: string, body: ShareInput) => call<ShareInfo>("POST", `/api/pages/${enc(pageId)}/shares`, body),
	updateShare: (id: string, body: ShareInput) => call<ShareInfo>("PATCH", `/api/shares/${enc(id)}`, body),

	settings: (signal?: AbortSignal) => call<Settings>("GET", "/api/settings", undefined, signal),
	updateSettings: (body: Partial<Settings>) => call<Settings>("PATCH", "/api/settings", body),
	connections: (signal?: AbortSignal) => call<Connection[]>("GET", "/api/connections", undefined, signal),
	updateConnection: (id: string, body: Partial<Pick<Connection, "name" | "canPublish" | "canShare" | "canDelete">>) =>
		call<Connection[]>("PATCH", `/api/connections/${enc(id)}`, body),
	deleteConnection: (id: string) => call<Connection[]>("DELETE", `/api/connections/${enc(id)}`),

	/** `search` is this page's own query string, passed on unchanged. */
	consentRequest: (search: string, signal?: AbortSignal) =>
		call<ConsentRequest>("GET", `/api/oauth/request${search}`, undefined, signal),
	consentDecision: (body: {
		handle: string;
		approve: boolean;
		canPublish: boolean;
		canShare: boolean;
		canDelete: boolean;
	}) => call<{ redirect: string }>("POST", "/api/oauth/decision", body),
};

/** WebAuthn options as the Worker sends them: binary fields are unpadded base64url. */
interface CredentialRef {
	type: "public-key";
	id: string;
}
export interface LoginOptions {
	challengeId: string;
	challenge: string;
	rpId: string;
	allowCredentials?: CredentialRef[] | null;
}
export interface RegisterOptions {
	challengeId: string;
	challenge: string;
	rp: PublicKeyCredentialRpEntity;
	user: { id: string; name: string; displayName: string };
	pubKeyCredParams: PublicKeyCredentialParameters[];
	excludeCredentials?: CredentialRef[] | null;
	authenticatorSelection?: AuthenticatorSelectionCriteria;
}
