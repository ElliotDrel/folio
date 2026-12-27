// JSON shapes shared by the Worker API and the React app. Timestamps are unix ms.

export interface PageFile {
	name: string;
	size: number;
	type: string;
}

export interface PageWarning {
	/** Warnings never block a publish. */
	kind: "phone-overflow" | "small-text" | "blocked-content" | "missing-viewport" | "external-link-broken";
	message: string;
}

export interface VersionInfo {
	n: number;
	entry: string;
	files: PageFile[];
	message: string;
	/** "You", or the name of the connection that published it. */
	agent: string;
	chatTitle: string;
	chatUrl: string;
	restoredFrom: number | null;
	warnings: PageWarning[];
	createdAt: number;
	/** Sandboxed URL of the entry file on the content host. Expires after about 12 hours. */
	viewUrl: string;
}

export interface CommentInfo {
	id: string;
	/** Replies point at a top-level comment. Replies have no replies. */
	parentId: string | null;
	version: number;
	quote: string;
	body: string;
	author: string;
	fromAgent: boolean;
	createdAt: number;
	resolvedAt: number | null;
	resolvedBy: string;
	resolvedVersion: number | null;
}

export type ShareState = "live" | "expired" | "off";

export interface ShareInfo {
	id: string;
	url: string;
	pageId: string;
	version: number;
	name: string;
	state: ShareState;
	/** Listed on Google and in the sitemap. Always false while a password is set. */
	google: boolean;
	/** null: never expires. */
	expiresAt: number | null;
	hasPassword: boolean;
	views: number;
	/** Approximate unique people. */
	visitors: number;
	lastViewedAt: number | null;
	createdBy: string;
	createdAt: number;
}

export interface PageSummary {
	id: string;
	url: string;
	title: string;
	tags: string[];
	pinned: boolean;
	version: number;
	agent: string;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
	openComments: number;
	/** Links that work now or, for a page in the trash, would work again after it is put back. */
	liveShares: number;
	views: number;
	visitors: number;
	/** The latest version, sandboxed, for the preview on the homepage. null in the trash, where pages are not served. */
	viewUrl: string | null;
	/** Search only: plain text with matches wrapped in \u0001 and \u0002. */
	snippet?: string;
}

export interface PageDetail extends PageSummary {
	/** Newest first. */
	versions: VersionInfo[];
	comments: CommentInfo[];
	shares: ShareInfo[];
}

export interface PageList {
	pages: PageSummary[];
	nextCursor: string | null;
	/** Tag counts over all pages that are not in the trash. */
	tags: Record<string, number>;
}

export interface PublishResult {
	id: string;
	url: string;
	version: number;
	title: string;
	/** True when the content matched the latest version, so no version was made. */
	unchanged: boolean;
	warnings: PageWarning[];
}

/** Something in a page that probably should not become public. */
export interface ScanFinding {
	kind: "secret" | "email" | "phone" | "local-path" | "private-address";
	/** Never contains the full secret. */
	preview: string;
	file: string;
	line: number;
}

export interface ShareInput {
	version?: number | "latest";
	name?: string;
	google?: boolean;
	/** null: never. Omitted: the default from settings on create, unchanged on update. */
	expiresAt?: number | null;
	/** null removes the password. */
	password?: string | null;
	/** false turns the link off, true turns it back on. */
	on?: boolean;
	/** Required when the scan found something. */
	acceptFindings?: boolean;
}

/** 409 body of a share create or move when the scan found something and acceptFindings was not set. */
export interface ShareBlocked {
	error: string;
	findings: ScanFinding[];
}

export interface Settings {
	shareGoogle: boolean;
	/** Days until new links expire. null: never. */
	shareExpiresDays: number | null;
}

export interface Connection {
	id: string;
	name: string;
	canPublish: boolean;
	canShare: boolean;
	canDelete: boolean;
	createdAt: number;
	lastUsedAt: number | null;
}

export interface PasskeyInfo {
	id: string;
	name: string;
	createdAt: number;
}

export interface Me {
	signedIn: boolean;
	/** No passkey exists yet, so the site is waiting for its owner. */
	needsSetup: boolean;
}

/** GET /api/oauth/request, for the consent screen. */
export interface ConsentRequest {
	handle: string;
	clientName: string;
	redirectHost: string;
}

/** Messages on the /api/live WebSocket, server to browser. */
export type LiveEvent =
	| { type: "welcome" }
	| { type: "page"; pageId: string; version: number }
	| { type: "page-deleted"; pageId: string }
	| { type: "comments"; pageId: string }
	| { type: "shares"; pageId: string };

export interface SelectionRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * postMessage protocol between the viewer (parent) and /_folio/bridge.js inside a page.
 * The parent accepts messages only from its own iframe's contentWindow. A page can send any of these at
 * any time, so none of them may file a comment. Only a press on one of Folio's own buttons does.
 */
export type BridgeToParent =
	| { folio: "ready" }
	/**
	 * What is selected and where, in CSS pixels from the top left of the page's window. Empty text and no
	 * rect mean there is nothing to comment on right now, also while the page scrolls.
	 */
	| { folio: "selection"; text: string; rect: SelectionRect | null }
	/** The reader pressed something in the page, so an open comment box closes. */
	| { folio: "press" }
	| { folio: "scroll"; y: number }
	| { folio: "copy"; text: string }
	/** The reader's picks and notes as text, each time they change. Empty when there are none. */
	| { folio: "answers"; text: string };
export type ParentToBridge = { folio: "restore-scroll"; y: number };
