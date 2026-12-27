// A fake Folio for building the interface without the Worker. Development builds only.
// Open any page with ?mock. Other values: ?mock=8 for that many pages, ?mock=empty, ?mock=signedout, ?mock=setup, ?mock=off.
// From the console: folioMock.publish(), folioMock.publish("newpage001"), folioMock.socket(false).
import type {
	CommentInfo,
	Connection,
	LiveEvent,
	Me,
	PageDetail,
	PageSummary,
	PasskeyInfo,
	Settings,
	ShareInfo,
	ShareInput,
	VersionInfo,
} from "../../shared/types.ts";
import { setTransport } from "../lib/api.ts";
import { type LiveSocket, setSocketFactory } from "../lib/live.ts";
import { AGENTS, makeComments, makeVersions, markdownOf, SEEDS, viewUrlOf } from "./data.ts";

const DAY = 86_400_000;
const now = () => Date.now();
let seq = 1;
const newId = (n: number) => `m${String(seq++).padStart(n - 1, "0")}`;

type Stored = Omit<PageDetail, "openComments" | "liveShares" | "views" | "visitors" | "viewUrl">;

export function installMock(mode: string) {
	const me: Me = {
		signedIn: mode !== "signedout" && mode !== "setup" && sessionStorage.getItem("folio:mock-out") !== "1",
		needsSetup: mode === "setup",
	};
	let settings: Settings = { shareGoogle: true, shareExpiresDays: null };
	let connections: Connection[] = mode === "empty" ? [] : makeConnections();
	let passkeys: PasskeyInfo[] = mode === "setup" ? [] : [{ id: "pk1", name: "MacBook", createdAt: now() - 40 * DAY }];
	const pages = new Map<string, Stored>();
	if (mode !== "empty" && mode !== "setup") {
		const all = seedPages();
		const kept = all.filter((p) => p.deletedAt === null).slice(0, Number.parseInt(mode, 10) || undefined);
		for (const p of all) if (p.deletedAt !== null || kept.includes(p)) pages.set(p.id, p);
	}

	const sockets = new Set<LiveSocket>();
	let socketsUp = true;
	const send = (e: LiveEvent) => {
		for (const s of sockets) s.onmessage?.(new MessageEvent("message", { data: JSON.stringify(e) }));
	};
	setSocketFactory(() => {
		const s: LiveSocket = {
			onmessage: null,
			onclose: null,
			send() {
				if (socketsUp) setTimeout(() => s.onmessage?.(new MessageEvent("message", { data: "pong" })), 20);
			},
			close() {
				sockets.delete(s);
			},
		};
		setTimeout(() => {
			if (!socketsUp) return s.onclose?.();
			sockets.add(s);
			s.onmessage?.(new MessageEvent("message", { data: JSON.stringify({ type: "welcome" }) }));
		}, 50);
		return s;
	});

	const detail = (p: Stored): PageDetail => ({
		...p,
		openComments: p.comments.filter((c) => !c.parentId && c.resolvedAt === null).length,
		liveShares: p.shares.filter((s) => s.state === "live").length,
		views: p.shares.reduce((n, s) => n + s.views, 0),
		visitors: p.shares.reduce((n, s) => n + s.visitors, 0),
		viewUrl: p.deletedAt === null ? viewUrlOf(p.title, p.version) : null,
		versions: p.versions.map((v) => ({ ...v, viewUrl: viewUrlOf(p.title, v.n) })),
	});
	const summary = (p: Stored): PageSummary => {
		const { versions: _v, comments: _c, shares: _s, ...rest } = detail(p);
		return rest;
	};
	const addVersion = (p: Stored, message: string, restoredFrom: number | null = null) => {
		const n = p.version + 1;
		const agent = restoredFrom ? "You" : AGENTS[n % AGENTS.length]!;
		const v: VersionInfo = {
			...p.versions[0]!,
			n,
			message,
			agent,
			chatUrl: "",
			chatTitle: "",
			warnings: [],
			restoredFrom,
			createdAt: now(),
			viewUrl: "",
		};
		Object.assign(p, { version: n, versions: [v, ...p.versions], agent, updatedAt: now() });
		send({ type: "page", pageId: p.id, version: n });
		return p;
	};

	(window as unknown as { folioMock: unknown }).folioMock = {
		publish(id = "q3budget26") {
			const p = pages.get(id);
			if (p) return addVersion(p, "Updated from the console").version;
			pages.set(id, blankPage(id, "A page that just arrived", now()));
			send({ type: "page", pageId: id, version: 1 });
			return 1;
		},
		/** Keeps the socket open but silent, as a sleeping network does. */
		freeze() {
			socketsUp = false;
		},
		socket(up: boolean) {
			socketsUp = up;
			if (!up) for (const s of [...sockets]) s.onclose?.();
			if (!up) sockets.clear();
		},
	};

	const applyShare = (p: Stored, s: ShareInfo, input: ShareInput): ShareInfo | Response => {
		const moving = input.version !== undefined;
		if (moving && !input.acceptFindings && /pricing/i.test(p.title)) {
			return reply(409, {
				error: "This page may contain private details.",
				findings: [
					{ kind: "secret", preview: "sk-live-51H…", file: "index.html", line: 214 },
					{ kind: "email", preview: "dana@example.com", file: "index.html", line: 88 },
					{ kind: "local-path", preview: "C:\\work\\pricing\\draft-final-v2.xlsx", file: "notes.md", line: 3 },
				],
			});
		}
		const next = { ...s };
		if (moving) next.version = input.version === "latest" ? p.version : Number(input.version);
		if (input.name !== undefined) next.name = input.name;
		if (input.google !== undefined) next.google = input.google;
		if (input.expiresAt !== undefined) next.expiresAt = input.expiresAt;
		if (input.password !== undefined) next.hasPassword = input.password !== null;
		if (next.hasPassword) next.google = false;
		const off = input.on === undefined ? next.state === "off" : !input.on;
		next.state = off ? "off" : next.expiresAt !== null && next.expiresAt <= now() ? "expired" : "live";
		return next;
	};

	const handle = (method: string, url: URL, body: Record<string, unknown>): Response => {
		const path = url.pathname;
		const m = (re: RegExp) => re.exec(path);
		if (path === "/api/me") return reply(200, me);
		if (path === "/api/auth/setup") {
			if (String(body.token).length < 4)
				return reply(403, { error: "That code is not right. Check it and try again." });
			sessionStorage.removeItem("folio:mock-out");
			return reply(200, Object.assign(me, { signedIn: true }));
		}
		if (path === "/api/auth/logout") {
			sessionStorage.setItem("folio:mock-out", "1");
			return reply(200, Object.assign(me, { signedIn: false }));
		}
		if (path.startsWith("/api/auth/login")) {
			return reply(400, { error: "Passkeys do not work with the mock. Use a recovery code of 4 letters or more." });
		}
		if (!me.signedIn) return reply(401, { error: "Sign in first." });

		if (path === "/api/passkeys/begin") return reply(400, { error: "Passkeys do not work with the mock." });
		const passkey = m(/^\/api\/passkeys\/(.+)$/);
		if (passkey) passkeys = passkeys.filter((p) => p.id !== passkey[1]);
		if (path.startsWith("/api/passkeys")) return reply(200, passkeys);

		if (path === "/api/settings") {
			settings = { ...settings, ...body };
			return reply(200, settings);
		}
		const connection = m(/^\/api\/connections\/(.+)$/);
		if (connection && method === "DELETE") connections = connections.filter((c) => c.id !== connection[1]);
		if (connection && method === "PATCH") {
			connections = connections.map((c) => (c.id === connection[1] ? { ...c, ...body } : c));
		}
		if (path.startsWith("/api/connections")) return reply(200, connections);

		if (path === "/api/oauth/request") {
			if (!url.searchParams.get("client_id")) return reply(400, { error: "The app sent an incomplete request." });
			return reply(200, { handle: "h1", clientName: "Claude Code", redirectHost: "localhost:41789" });
		}
		if (path === "/api/oauth/decision") return reply(200, { redirect: `/?connected=${body.approve}` });

		if (path === "/api/pages") return listPages(url.searchParams);

		const comment = m(/^\/api\/comments\/(.+)$/);
		if (comment) {
			const p = [...pages.values()].find((x) => x.comments.some((c) => c.id === comment[1]));
			if (!p) return reply(404, { error: "That comment is gone." });
			p.comments =
				method === "DELETE"
					? p.comments.filter((c) => c.id !== comment[1] && c.parentId !== comment[1])
					: p.comments.map((c) =>
							c.id === comment[1]
								? {
										...c,
										resolvedAt: body.resolved ? now() : null,
										resolvedBy: body.resolved ? "You" : "",
										resolvedVersion: null,
									}
								: c,
						);
			return reply(200, p.comments);
		}
		const share = m(/^\/api\/shares\/(.+)$/);
		if (share) {
			const p = [...pages.values()].find((x) => x.shares.some((s) => s.id === share[1]));
			const s = p?.shares.find((x) => x.id === share[1]);
			if (!p || !s) return reply(404, { error: "That link is gone." });
			const next = applyShare(p, s, body);
			if (next instanceof Response) return next;
			p.shares = p.shares.map((x) => (x.id === next.id ? next : x));
			return reply(200, next);
		}

		const at = m(/^\/api\/pages\/([^/]+)(?:\/(.+))?$/);
		const p = at && pages.get(at[1]!);
		if (!at || !p) return reply(404, { error: "There is no page with that address." });
		const rest = at[2] ?? "";
		if (rest === "" && method === "DELETE") {
			p.deletedAt = now();
			send({ type: "page-deleted", pageId: p.id });
			return reply(200, { ok: true });
		}
		if (rest === "" && method === "PATCH") Object.assign(p, body);
		if (rest === "recover") p.deletedAt = null;
		if (rest === "restore") addVersion(p, "", Number(body.version));
		const md = /^versions\/(\d+)\/markdown$/.exec(rest);
		if (md) return reply(200, { markdown: markdownOf(p.title, Number(md[1])), truncated: false });
		if (rest === "comments") {
			const c: CommentInfo = {
				id: newId(8),
				parentId: (body.parentId as string) ?? null,
				version: Number(body.version),
				quote: (body.quote as string) ?? "",
				body: String(body.body),
				author: "You",
				fromAgent: false,
				createdAt: now(),
				resolvedAt: null,
				resolvedBy: "",
				resolvedVersion: null,
			};
			p.comments = [...p.comments, c];
			return reply(200, p.comments);
		}
		if (rest === "shares") {
			const id = newId(12);
			const fresh: ShareInfo = {
				...blankShare(p.id, id),
				google: settings.shareGoogle,
				expiresAt: settings.shareExpiresDays === null ? null : now() + settings.shareExpiresDays * DAY,
			};
			const made = applyShare(p, fresh, { version: "latest", ...body });
			if (made instanceof Response) return made;
			p.shares = [made, ...p.shares];
			return reply(200, made);
		}
		return reply(200, detail(p));
	};

	const listPages = (q: URLSearchParams): Response => {
		const text = (q.get("q") ?? "").toLowerCase();
		const tag = q.get("tag");
		const filter = q.get("filter");
		const kept = [...pages.values()].filter((p) => p.deletedAt === null);
		const found = [...pages.values()]
			.filter((p) => (filter === "trash" ? p.deletedAt !== null : p.deletedAt === null))
			.filter((p) => filter !== "shared" || p.shares.some((s) => s.state === "live"))
			.filter((p) => !tag || p.tags.includes(tag))
			.filter((p) => !text || `${p.title} ${markdownOf(p.title, p.version)}`.toLowerCase().includes(text))
			.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
		const start = Number(q.get("cursor") ?? 0);
		const tags: Record<string, number> = {};
		for (const p of kept) for (const t of p.tags) tags[t] = (tags[t] ?? 0) + 1;
		return reply(200, {
			pages: found.slice(start, start + 20).map((p) => ({
				...summary(p),
				...(text ? { snippet: snippet(markdownOf(p.title, p.version), text) } : {}),
			})),
			nextCursor: start + 20 < found.length ? String(start + 20) : null,
			tags,
		});
	};

	setTransport(async (path, init) => {
		await new Promise((r) => setTimeout(r, 120 + Math.random() * 200));
		if (init.signal?.aborted) throw new DOMException("Stopped", "AbortError");
		if (!navigator.onLine) throw new TypeError("offline");
		const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
		return handle(init.method ?? "GET", new URL(path, location.origin), body);
	});
}

function reply(status: number, data: unknown): Response {
	return new Response(JSON.stringify(data), { status });
}

function snippet(text: string, q: string): string {
	const flat = text.replace(/[#*\n]+/g, " ");
	const at = flat.toLowerCase().indexOf(q);
	if (at < 0) return flat.slice(0, 160);
	const from = Math.max(0, at - 60);
	return `${from ? "…" : ""}${flat.slice(from, at)}\u0001${flat.slice(at, at + q.length)}\u0002${flat.slice(at + q.length, at + 110)}…`;
}

function blankShare(pageId: string, id: string): ShareInfo {
	return {
		id,
		url: `${location.origin}/s/${id}`,
		pageId,
		version: 1,
		name: "",
		state: "live",
		google: true,
		expiresAt: null,
		hasPassword: false,
		views: 0,
		visitors: 0,
		lastViewedAt: null,
		createdBy: "You",
		createdAt: now(),
	};
}

function blankPage(id: string, title: string, at: number): Stored {
	const versions = makeVersions(title, 1, at);
	return {
		id,
		url: `${location.origin}/${id}`,
		title,
		tags: [],
		pinned: false,
		version: 1,
		agent: versions[0]!.agent,
		createdAt: at,
		updatedAt: at,
		deletedAt: null,
		versions,
		comments: [],
		shares: [],
	};
}

function seedPages(): Stored[] {
	return SEEDS.map((s, i) => {
		const at = now() - s.age;
		const versions = makeVersions(s.title, s.versions, at, i);
		const p: Stored = {
			...blankPage(s.id, s.title, at),
			tags: s.tags,
			pinned: s.pinned ?? false,
			version: s.versions,
			versions,
			agent: versions[0]!.agent,
			deletedAt: s.trashed ? now() - DAY : null,
			comments: s.comments ? makeComments(s.versions, at) : [],
		};
		p.shares = (s.shares ?? []).map((extra, k) => ({
			...blankShare(s.id, `sh${i}x${k}abcdefgh`.slice(0, 12)),
			createdAt: at - k * DAY,
			...extra,
		}));
		return p;
	});
}

function makeConnections(): Connection[] {
	const base = { canPublish: true, canShare: true, canDelete: false };
	return [
		{ id: "c1", name: "Claude Code", ...base, createdAt: now() - 40 * DAY, lastUsedAt: now() - 240_000 },
		{ id: "c2", name: "claude.ai", ...base, canShare: false, createdAt: now() - 12 * DAY, lastUsedAt: now() - DAY },
		{ id: "c3", name: "ChatGPT", ...base, canPublish: false, createdAt: now() - 2 * DAY, lastUsedAt: null },
	];
}
