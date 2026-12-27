/** Unsent comments live in local storage, so an update, reload or expired sign-in never loses one. */
export interface Draft {
	body: string;
	quote: string;
	/** The version the quote was taken from. */
	version: number | null;
	replies: Record<string, string>;
}

const PREFIX = "folio:draft:";
export const emptyDraft: Draft = { body: "", quote: "", version: null, replies: {} };

export function readDraft(pageId: string): Draft {
	try {
		const raw = localStorage.getItem(PREFIX + pageId);
		return raw ? { ...emptyDraft, ...(JSON.parse(raw) as Partial<Draft>) } : emptyDraft;
	} catch {
		return emptyDraft;
	}
}

export function saveDraft(pageId: string, d: Draft) {
	try {
		const empty = !d.body && !d.quote && !Object.values(d.replies).some(Boolean);
		if (empty) localStorage.removeItem(PREFIX + pageId);
		else localStorage.setItem(PREFIX + pageId, JSON.stringify(d));
	} catch {
		// Storage can be full or blocked. The draft still lives in memory.
	}
}

export function clearDrafts() {
	try {
		for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
	} catch {
		// Nothing stored.
	}
}
