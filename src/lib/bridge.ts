import type { BridgeToParent, SelectionRect } from "../../shared/types.ts";

const MAX_COPY = 5_000_000;
export const MAX_QUOTE = 1000;
/** The most a comment can hold. */
export const MAX_ANSWERS = 20_000;
const MAX_DISTANCE = 10_000_000;

/**
 * Text from a page can end up in a comment, which agents follow as the owner's words. So everything in
 * it has to be visible: no invisible or direction-changing characters, and no gap that pushes a line
 * out of sight. The two joiners and the emoji variants stay, because real text needs them.
 */
export function visibleText(text: string, max: number): string {
	return text
		.slice(0, max)
		.replace(/\r\n?|[\u2028\u2029]/g, "\n")
		.replace(/(?!\n|\t|\u200c|\u200d|\ufe0e|\ufe0f)[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cs}\p{Co}]/gu, "")
		.replace(/[^\S\n]+$/gm, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function readRect(value: unknown): SelectionRect | null {
	if (typeof value !== "object" || value === null) return null;
	const { x, y, width, height } = value as Record<string, unknown>;
	const ok = (n: unknown): n is number => typeof n === "number" && Math.abs(n) <= MAX_DISTANCE;
	return ok(x) && ok(y) && ok(width) && ok(height) && width >= 0 && height >= 0 ? { x, y, width, height } : null;
}

/** Pages are not trusted, so every message is checked before it is used. */
export function readBridge(data: unknown): BridgeToParent | null {
	if (typeof data !== "object" || data === null) return null;
	const m = data as Record<string, unknown>;
	switch (m.folio) {
		case "ready":
			return { folio: "ready" };
		case "press":
			return { folio: "press" };
		case "scroll":
			return typeof m.y === "number" && Number.isFinite(m.y) ? { folio: "scroll", y: Math.max(0, m.y) } : null;
		case "selection": {
			if (typeof m.text !== "string") return null;
			const text = visibleText(m.text, MAX_QUOTE);
			const rect = readRect(m.rect);
			return text && rect ? { folio: "selection", text, rect } : { folio: "selection", text: "", rect: null };
		}
		case "answers":
			return typeof m.text === "string" ? { folio: "answers", text: visibleText(m.text, MAX_ANSWERS) } : null;
		case "copy":
			return typeof m.text === "string" && m.text && m.text.length <= MAX_COPY ? { folio: "copy", text: m.text } : null;
		default:
			return null;
	}
}
