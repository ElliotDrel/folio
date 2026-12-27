// One-time upload links, signed downloads, ChatGPT files and text edits.
import type { PublishResult } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import { parseHeaderValue, parseMultipart, R2Sink } from "../lib/multipart.ts";
import {
	b64url,
	baseName,
	cleanName,
	contentType,
	dec,
	enc,
	HttpError,
	hashSecret,
	hmac,
	randomBytes,
	safeEqual,
	unb64url,
} from "../lib/util.ts";
import { requirePermission } from "./connections.ts";
import type { PublishMeta } from "./pages.ts";
import { commitUpload, fileHash, getVersion, pageId, type StoredFile } from "./pages.ts";

export interface UploadLinkInput {
	pageId?: string;
	baseVersion?: number;
	meta: PublishMeta;
}
export interface TextEdit {
	oldText: string;
	newText: string;
	replaceAll?: boolean;
}

const lifetime = 15 * 60000;
const limit = 50 << 20;
const tooBig = () => new HttpError(413, "Keep the upload within 50 MB.");
async function connection(c: Ctx, id: string): Promise<Actor> {
	const row = await c.db
		.prepare("SELECT name,can_publish FROM connections WHERE id=? AND revoked_at IS NULL")
		.bind(id)
		.first<{ name: string; can_publish: number }>();
	if (!row) throw new HttpError(403, "Reconnect to Folio and request a new link.");
	const actor: Actor = {
		kind: "agent",
		connectionId: id,
		name: row.name,
		canPublish: !!row.can_publish,
		canDelete: false,
		canShare: false,
	};
	requirePermission(actor, "publish");
	return actor;
}
export async function createUploadLink(
	c: Ctx,
	actor: Actor,
	input: UploadLinkInput,
): Promise<{ url: string; expiresAt: number }> {
	requirePermission(actor, "publish");
	if (actor.kind !== "agent") throw new HttpError(403, "Request an upload link through a connected app.");
	await connection(c, actor.connectionId);
	if (input.pageId !== undefined) {
		const current = await c.db
			.prepare("SELECT latest FROM pages WHERE id=? AND deleted_at IS NULL")
			.bind(input.pageId)
			.first<number>("latest");
		if (!current) throw new HttpError(404, "Check the page id.");
		if (input.baseVersion !== current)
			throw new HttpError(409, `Current version is ${current}. Read it and retry with base_version ${current}.`);
	}
	const secret = b64url(randomBytes(32)),
		expiresAt = Date.now() + lifetime;
	await c.db
		.prepare("INSERT INTO uploads(hash,page_id,base_version,meta,connection_id,expires_at) VALUES(?,?,?,?,?,?)")
		.bind(
			await hashSecret(secret),
			input.pageId ?? null,
			input.baseVersion ?? null,
			JSON.stringify(input.meta),
			actor.connectionId,
			expiresAt,
		)
		.run();
	return { url: `${c.publicUrl}/u/${secret}`, expiresAt };
}
type Link = {
	page_id: string | null;
	base_version: number | null;
	connection_id: string;
	meta: string;
	result: string | null;
	content_hash: string | null;
	expires_at: number;
};
function defaultName(type: string) {
	switch (type) {
		case "text/markdown":
			return "index.md";
		case "text/plain":
			return "index.txt";
		case "application/json":
			return "index.json";
		case "application/pdf":
			return "index.pdf";
		default:
			return "index.html";
	}
}
async function stage(c: Ctx, id: string, body: ReadableStream<Uint8Array> | null, name: string, boundary?: string) {
	if (!body) throw new HttpError(400, "Send a file.");
	const prefix = `files/${id}/${crypto.randomUUID()}/`;
	const files: StoredFile[] = [];
	const keys: string[] = [];
	let open: R2Sink | undefined;
	function begin(raw: string) {
		const name = cleanName(raw),
			key = prefix + name;
		if (keys.includes(key)) throw new HttpError(400, `Duplicate file: ${name}`);
		if (keys.length >= 200) throw new HttpError(413, "Send at most 200 files.");
		keys.push(key);
		const sink = new R2Sink(c.files, key);
		open = sink;
		return {
			sink,
			done(size: number) {
				files.push({ key, name, type: contentType(name), size, sha256: sink.hash.digest("hex") });
				open = undefined;
			},
		};
	}
	try {
		if (boundary !== undefined) {
			if (!boundary || boundary.length > 70) throw new HttpError(400, "Provide a multipart boundary.");
			await parseMultipart(body, boundary, limit, tooBig, {
				field() {},
				async file(_, name) {
					return begin(name);
				},
			});
		} else {
			const { sink, done } = begin(name);
			let total = 0;
			for await (const chunk of body) {
				total += chunk.length;
				if (total > limit) throw tooBig();
				await sink.write(chunk);
			}
			done(await sink.close());
		}
		if (!files.length) throw new HttpError(400, "Send at least one file.");
		return files;
	} catch (e) {
		await open?.abort();
		if (keys.length) await c.files.delete(keys);
		throw e;
	}
}
export async function receiveUpload(c: Ctx, secret: string): Promise<PublishResult> {
	const secretHash = await hashSecret(secret);
	const now = Date.now();
	const claimed = await c.db
		.prepare(
			// A claim older than two minutes belongs to an upload that died.
			"UPDATE uploads SET claimed_at=?1 WHERE hash=?2 AND expires_at>?1 AND coalesce(claimed_at,0)<?1-120000 AND result IS NULL RETURNING *",
		)
		.bind(now, secretHash)
		.first<Link>();
	const link = claimed ?? (await c.db.prepare("SELECT * FROM uploads WHERE hash=?").bind(secretHash).first<Link>());
	if (!link || link.expires_at <= now) throw new HttpError(410, "Request a new upload link.");
	if (!claimed && !link.result) throw new HttpError(409, "This upload is in progress. Retry shortly.");
	try {
		await connection(c, link.connection_id);
		const headers = c.req.headers;
		if (Number(headers.get("content-length")) > limit) throw tooBig();
		const { type, params } = parseHeaderValue(headers.get("content-type") ?? "");
		const name =
			parseHeaderValue(headers.get("content-disposition") ?? "").params.filename ??
			c.url.searchParams.get("name") ??
			defaultName(type);
		const meta: PublishMeta = JSON.parse(link.meta);
		const files = await stage(
			c,
			link.page_id ?? pageId(),
			c.req.body,
			name,
			type === "multipart/form-data" ? (params.boundary ?? "") : undefined,
		);
		let contentHash: string;
		try {
			contentHash = await fileHash(files, meta.entry ?? "");
			if (link.result) {
				if (contentHash !== link.content_hash)
					throw new HttpError(409, "This link already published different files. Request a new link.");
				return JSON.parse(link.result);
			}
		} catch (e) {
			if (!link.result) await c.files.delete(files.map((f) => f.key));
			throw e;
		} finally {
			if (link.result) await c.files.delete(files.map((f) => f.key));
		}
		// Permission may have been withdrawn while the file was arriving.
		const actor = await connection(c, link.connection_id).catch(async (e) => {
			await c.files.delete(files.map((f) => f.key));
			throw e;
		});
		return await commitUpload(
			c,
			actor,
			{ pageId: link.page_id, baseVersion: link.base_version, meta, files },
			{ secretHash, contentHash },
		);
	} catch (e) {
		if (claimed)
			await c.db.prepare("UPDATE uploads SET claimed_at=NULL WHERE hash=? AND result IS NULL").bind(secretHash).run();
		throw e;
	}
}

const fileHosts = ["files.oaiusercontent.com", ".oaiusercontent.com"];
function fileUrl(raw: string, base?: URL) {
	let url: URL;
	try {
		url = new URL(raw, base);
	} catch {
		throw new HttpError(400, "Provide a valid file URL.");
	}
	if (
		url.protocol !== "https:" ||
		url.port ||
		url.username ||
		url.password ||
		!fileHosts.some((host) => (host.startsWith(".") ? url.hostname.endsWith(host) : url.hostname === host))
	)
		throw new HttpError(400, "Use an HTTPS OpenAI file URL.");
	return url;
}
export async function publishRemoteFile(
	c: Ctx,
	actor: Actor,
	file: { downloadUrl: string; fileId: string; fileName?: string; mimeType?: string },
	input: UploadLinkInput,
): Promise<PublishResult> {
	requirePermission(actor, "publish");
	if (actor.kind !== "agent") throw new HttpError(403, "Publish through a connected app.");
	// ChatGPT repeats a call when it loses the reply. The same file must not become a second page.
	const receipt = await hashSecret(
		JSON.stringify(["file", actor.connectionId, file.fileId, input.pageId ?? null, input.baseVersion ?? null]),
	);
	const now = Date.now();
	const claimed = await c.db
		.prepare(`INSERT INTO uploads(hash,page_id,base_version,meta,connection_id,expires_at,claimed_at) VALUES(?1,?2,?3,'{}',?4,?5,?6)
 ON CONFLICT(hash) DO UPDATE SET claimed_at=?6 WHERE result IS NULL AND coalesce(claimed_at,0)<?6-120000 RETURNING 1 ok`)
		.bind(receipt, input.pageId ?? null, input.baseVersion ?? null, actor.connectionId, now + 86400000, now)
		.first();
	if (!claimed) {
		const result = await c.db.prepare("SELECT result FROM uploads WHERE hash=?").bind(receipt).first<string>("result");
		if (result) return JSON.parse(result);
		throw new HttpError(409, "This file is being published. Retry shortly.");
	}
	try {
		return await fetchAndPublish(c, actor, file, input, receipt);
	} catch (e) {
		await c.db.prepare("UPDATE uploads SET claimed_at=NULL WHERE hash=? AND result IS NULL").bind(receipt).run();
		throw e;
	}
}
async function fetchAndPublish(
	c: Ctx,
	actor: Actor,
	file: { downloadUrl: string; fileName?: string; mimeType?: string },
	input: UploadLinkInput,
	secretHash: string,
): Promise<PublishResult> {
	let url = fileUrl(file.downloadUrl);
	for (let hop = 0; hop <= 4; hop++) {
		const res = await fetch(url, { redirect: "manual" });
		const location = res.headers.get("location");
		if (res.status >= 300 && res.status < 400 && location) {
			await res.body?.cancel();
			url = fileUrl(location, url);
			continue;
		}
		if (!res.ok) throw new HttpError(400, "Download failed. Attach the file again.");
		if (Number(res.headers.get("content-length")) > limit) {
			await res.body?.cancel();
			throw tooBig();
		}
		const name =
			file.fileName ??
			parseHeaderValue(res.headers.get("content-disposition") ?? "").params.filename ??
			defaultName(parseHeaderValue(file.mimeType ?? res.headers.get("content-type") ?? "").type);
		const files = await stage(c, input.pageId ?? pageId(), res.body, name);
		return commitUpload(
			c,
			actor,
			{ pageId: input.pageId ?? null, baseVersion: input.baseVersion ?? null, meta: input.meta, files },
			{ secretHash, contentHash: await fileHash(files, input.meta.entry ?? "") },
		);
	}
	throw new HttpError(400, "Too many redirects. Attach the file again.");
}

export async function editPage(
	c: Ctx,
	actor: Actor,
	pageId: string,
	baseVersion: number,
	edits: TextEdit[],
	meta: PublishMeta,
): Promise<PublishResult> {
	requirePermission(actor, "publish");
	const v = await getVersion(c, pageId, "latest");
	if (!v) throw new HttpError(404, "Check the page id.");
	if (v.n !== baseVersion)
		throw new HttpError(409, `Current version is ${v.n}. Read it and retry with base_version ${v.n}.`);
	const file = v.files.find((f) => f.name === v.entry);
	if (!file?.type.startsWith("text/")) throw new HttpError(400, "Choose a text page.");
	const obj = await c.files.get(file.key);
	if (!obj) throw new HttpError(404, "Entry file missing.");
	let text = await obj.text();
	for (const [i, { oldText, newText, replaceAll }] of edits.entries()) {
		let count = 0;
		if (oldText)
			for (
				let pos = text.indexOf(oldText);
				pos !== -1;
				pos = text.indexOf(oldText, pos + (replaceAll ? oldText.length : 1))
			)
				count++;
		if (!count || (!replaceAll && count !== 1))
			throw new HttpError(
				400,
				`Edit ${i + 1} had ${count} matches. Provide unique text or set replaceAll for multiple matches.`,
			);
		if (text.length + count * (newText.length - oldText.length) > limit) throw tooBig();
		text = text.replaceAll(oldText, () => newText);
	}
	const files = await stage(c, pageId, new Response(text).body, v.entry);
	return commitUpload(c, actor, { pageId, baseVersion, files, meta: { ...meta, keepFiles: true, entry: v.entry } });
}
async function signature(c: Ctx, data: string) {
	return b64url(await hmac(await c.signKey(), `download:${data}`));
}
export async function downloadUrl(c: Ctx, pageId: string, n: number, fileName: string): Promise<string> {
	const data = b64url(enc.encode(JSON.stringify([pageId, n, cleanName(fileName), Date.now() + lifetime])));
	return `${c.publicUrl}/d/${data}.${await signature(c, data)}`;
}
export async function serveDownload(c: Ctx, signed: string): Promise<Response> {
	const [data, sig, ...extra] = signed.split(".");
	const bytes = unb64url(data);
	if (!bytes || !sig || extra.length || !(await safeEqual(sig, await signature(c, data))))
		throw new HttpError(403, "Request a valid download link.");
	const [id, n, name, expiry] = JSON.parse(dec.decode(bytes));
	if (expiry <= Date.now()) throw new HttpError(410, "Request a new download link.");
	const v = await getVersion(c, id, n);
	const file = v?.files.find((f) => f.name === name);
	const obj = file && (await c.files.get(file.key));
	if (!obj) throw new HttpError(404, "File not found.");
	return new Response(obj.body, {
		headers: {
			"Content-Disposition": `attachment; filename="${baseName(name)}"`,
			"Content-Type": "application/octet-stream",
			"Content-Security-Policy": "sandbox; default-src 'none'",
			"X-Content-Type-Options": "nosniff",
			"Cache-Control": "private, no-store",
		},
	});
}
