// Share links. Owner: backend-sharing.
import type { ScanFinding, ShareInfo, ShareInput } from "../../shared/types.ts";
import type { Actor, Ctx } from "../ctx.ts";

/** Thrown when the scan found something and acceptFindings was not set. Routes answer 409. */
export class ShareBlockedError extends Error {
	constructor(readonly findings: ScanFinding[]) {
		super("This page may contain private details. Check the findings before making it public.");
	}
}

const todo = (): never => {
	throw new Error("not built yet");
};

/** Oldest first. */
export async function listShares(_c: Ctx, _pageId: string): Promise<ShareInfo[]> {
	return todo();
}
export async function createShare(_c: Ctx, _actor: Actor, _pageId: string, _input: ShareInput): Promise<ShareInfo> {
	return todo();
}
export async function updateShare(_c: Ctx, _actor: Actor, _shareId: string, _input: ShareInput): Promise<ShareInfo> {
	return todo();
}
