const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const shortDate = (ts: number, now: number) =>
	new Date(ts).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		...(new Date(ts).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
	});

/** "just now", "5 min ago", "3 hours ago", "yesterday", "4 days ago", then a date. */
export function ago(ts: number, now = Date.now()): string {
	const d = now - ts;
	if (d < MIN) return "just now";
	if (d < HOUR) return `${Math.floor(d / MIN)} min ago`;
	if (d < DAY) return plural(Math.floor(d / HOUR), "hour", "hours", " ago");
	const midnight = new Date(now).setHours(0, 0, 0, 0);
	const days = Math.ceil((midnight - ts) / DAY);
	if (days <= 1) return "yesterday";
	if (days < 7) return `${days} days ago`;
	return shortDate(ts, now);
}

export function dateTime(ts: number): string {
	return new Date(ts).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

export function plural(n: number, one: string, many: string, suffix = ""): string {
	return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}${suffix}`;
}

/** What the expiry of a link means today. */
export function expiryText(expiresAt: number | null, now = Date.now()): string {
	if (expiresAt === null) return "Never expires";
	if (expiresAt <= now) return `Expired ${ago(expiresAt, now)}`;
	const left = expiresAt - now;
	if (left < HOUR) return "Expires within the hour";
	if (left < DAY) return `Expires in ${plural(Math.round(left / HOUR), "hour", "hours")}`;
	if (left < 14 * DAY) return `Expires in ${plural(Math.round(left / DAY), "day", "days")}`;
	return `Expires ${shortDate(expiresAt, now)}`;
}

export const daysFromNow = (days: number, now = Date.now()) => now + days * DAY;

/** The last moment of a date from a date input, in the owner's own time zone. */
export function endOfDay(value: string): number | null {
	const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
	if (!m) return null;
	return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime();
}

export function dateInputValue(ts: number): string {
	const d = new Date(ts);
	const two = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Splits a search snippet on its match marks. Even entries are plain, odd entries matched. */
export function snippetParts(snippet: string): string[] {
	const parts: string[] = [];
	let open = false;
	let rest = snippet;
	while (rest) {
		const at = rest.indexOf(open ? "\u0002" : "\u0001");
		parts.push(at < 0 ? rest : rest.slice(0, at));
		if (at < 0) break;
		rest = rest.slice(at + 1);
		open = !open;
	}
	return parts.map((p) => p.replace(/[\u0001\u0002]/g, ""));
}

/** Only ever returns a path on this site, so a crafted link cannot send the owner elsewhere. */
export function safeNext(next: string | null): string {
	if (!next?.startsWith("/")) return "/";
	try {
		const url = new URL(next, "https://folio.invalid");
		if (url.origin !== "https://folio.invalid" || /^\/(login|setup)\/?$/.test(url.pathname)) return "/";
		// "/.//other.site" comes out as "//other.site", which a browser reads as another site.
		if (url.pathname.startsWith("//")) return "/";
		return url.pathname + url.search + url.hash;
	} catch {
		return "/";
	}
}

/**
 * The full address when a path must load from the server instead of the app: consent needs its exact
 * query, and raw files are not part of the app. null when the app can show it.
 */
export function fullLoad(path: string, origin: string): string | null {
	if (!/^\/(authorize|[^/?#]+(\/v\d+)?\/(raw|md))([?#]|$)/.test(path)) return null;
	const url = new URL(path, origin);
	return url.origin === origin ? url.href : null;
}

/** Links that came from an agent: only ordinary web links are clickable. */
export function webUrl(url: string): string | null {
	return /^https?:\/\//i.test(url) ? url : null;
}
