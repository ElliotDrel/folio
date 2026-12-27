import type { BridgeToParent, ParentToBridge } from "../../shared/types.ts";

const MAX_COPY = 5_000_000;
export const MAX_QUOTE = 1000;

/** Pages are not trusted, so every message is checked before it is used. */
export function readBridge(data: unknown): BridgeToParent | null {
	if (typeof data !== "object" || data === null) return null;
	const m = data as Record<string, unknown>;
	switch (m.folio) {
		case "ready":
			return { folio: "ready" };
		case "scroll":
			return typeof m.y === "number" && Number.isFinite(m.y) ? { folio: "scroll", y: Math.max(0, m.y) } : null;
		case "selection":
			return typeof m.text === "string" ? { folio: "selection", text: m.text.trim().slice(0, MAX_QUOTE) } : null;
		case "answers":
			return typeof m.pending === "boolean" ? { folio: "answers", pending: m.pending } : null;
		case "copy":
			return typeof m.text === "string" && m.text && m.text.length <= MAX_COPY ? { folio: "copy", text: m.text } : null;
		default:
			return null;
	}
}

export function sendToPage(frame: HTMLIFrameElement | undefined, m: ParentToBridge) {
	// A sandboxed page has no origin of its own to name, and a scroll position is not secret.
	frame?.contentWindow?.postMessage(m, "*");
}
