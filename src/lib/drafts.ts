/** Unsent comments live in local storage, so an update, reload or expired sign-in never loses one. */
export interface Draft {
	body: string;
	quote: string;
	/** The version on screen when this comment was started, or the one its quote comes from. */
	version: number | null;
	replies: Record<string, ReplyDraft>;
}

export interface ReplyDraft {
	body: string;
	version: number | null;
}

const PREFIX = "folio:draft:";
export const emptyDraft: Draft = { body: "", quote: "", version: null, replies: {} };

export function readDraft(pageId: string): Draft {
	try {
		const raw = localStorage.getItem(PREFIX + pageId);
		if (!raw) return emptyDraft;
		const d = { ...emptyDraft, ...(JSON.parse(raw) as Partial<Draft>) };
		// Replies were plain text before they remembered a version.
		const replies = Object.entries(d.replies as Record<string, string | ReplyDraft>).map(([id, r]) => [
			id,
			typeof r === "string" ? { body: r, version: null } : r,
		]);
		return { ...d, replies: Object.fromEntries(replies) };
	} catch {
		return emptyDraft;
	}
}

export function saveDraft(pageId: string, d: Draft) {
	try {
		const empty = !d.body && !d.quote && !Object.values(d.replies).some((r) => r.body);
		if (empty) localStorage.removeItem(PREFIX + pageId);
		else localStorage.setItem(PREFIX + pageId, JSON.stringify(d));
	} catch {
		// Storage can be full or blocked. The draft still lives in memory.
	}
}

/** How many pages have an unsent comment in this browser. */
export function countDrafts(): number {
	try {
		return Object.keys(localStorage).filter((key) => key.startsWith(PREFIX)).length;
	} catch {
		return 0;
	}
}

export function clearDrafts() {
	try {
		for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
	} catch {
		// Nothing stored.
	}
}
