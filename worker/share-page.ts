// HTML of public share pages. Pure functions with inline CSS and no React. Owner: ui-share.

export interface SharePageData {
	kind: "page";
	shareId: string;
	title: string;
	description: string;
	/** Absolute URL of this share page. */
	url: string;
	/** Absolute preview image URL. null for password links. */
	previewUrl: string | null;
	google: boolean;
	/** Content-host URL for the iframe. */
	contentUrl: string;
	/** Text of the page for search engines and readers without scripts. Plain text. */
	text: string;
	updatedAt: number;
	expiresAt: number | null;
	/** Nonce for the inline script and style. */
	nonce: string;
}
export interface UnlockPageData {
	kind: "unlock";
	shareId: string;
	error: string | null;
	nonce: string;
}
export interface GonePageData {
	kind: "gone";
	reason: "not-found" | "off" | "expired";
	nonce: string;
}

/** Every value is untrusted text and must be escaped. */
export function renderSharePage(data: SharePageData | UnlockPageData | GonePageData): string {
	return `<!doctype html><title>Folio</title><p>${data.kind}</p>`;
}
