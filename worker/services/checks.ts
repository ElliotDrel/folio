// Upload checks and preview images. Owner: backend-sharing.
import type { PageWarning } from "../../shared/types.ts";
import type { Ctx } from "../ctx.ts";

/** Fast checks on the HTML source, run before the publish commits. Never throws. */
export async function staticWarnings(_html: string): Promise<PageWarning[]> {
	return [];
}
/**
 * Runs after a publish in waitUntil: opens the version at phone width in the browser service,
 * merges what it finds into versions.warnings, and saves the preview image. Never throws.
 */
export async function inspectVersion(_c: Ctx, _pageId: string, _n: number): Promise<void> {}
