// One-time upload links, signed downloads, ChatGPT files and text edits. Owner: backend-core.
import type { PublishResult } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";
import type { PublishMeta } from "./pages.ts";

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

const todo = (): never => {
	throw new Error("not built yet");
};

/** `url` is `${publicUrl}/u/{secret}`. */
export async function createUploadLink(
	_c: Ctx,
	_actor: Actor,
	_input: UploadLinkInput,
): Promise<{ url: string; expiresAt: number }> {
	return todo();
}
/** Handles PUT/POST /u/{secret}: one raw file, or multipart/form-data with several. */
export async function receiveUpload(_c: Ctx, _secret: string): Promise<PublishResult> {
	return todo();
}
/** Downloads a file ChatGPT attached to a tool call, then publishes it. */
export async function publishRemoteFile(
	_c: Ctx,
	_actor: Actor,
	_file: { downloadUrl: string; fileName?: string; mimeType?: string },
	_input: UploadLinkInput,
): Promise<PublishResult> {
	return todo();
}
/** Exact text replacement in the entry file. Each oldText must match once unless replaceAll is set. */
export async function editPage(
	_c: Ctx,
	_actor: Actor,
	_pageId: string,
	_baseVersion: number,
	_edits: TextEdit[],
	_meta: PublishMeta,
): Promise<PublishResult> {
	return todo();
}
/** Signed `${publicUrl}/d/…` link to one file of one version, valid 15 minutes. */
export async function downloadUrl(_c: Ctx, _pageId: string, _n: number, _fileName: string): Promise<string> {
	return todo();
}
export async function serveDownload(_c: Ctx, _signed: string): Promise<Response> {
	return todo();
}
