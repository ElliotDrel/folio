// Page files on the content host. Owner: backend-sharing.
import type { Ctx } from "../ctx.ts";

const todo = (): never => {
	throw new Error("not built yet");
};

/** Signed content-host URL of a version's entry file, for the owner's viewer. Stable for an hour. */
export async function viewUrl(_c: Ctx, _pageId: string, _n: number, _entry: string): Promise<string> {
	return todo();
}
/** Every request that arrives on the content host. */
export async function serveContentHost(_c: Ctx): Promise<Response> {
	return todo();
}
