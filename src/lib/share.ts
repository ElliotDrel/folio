import type { ShareState } from "../../shared/types.ts";
import { daysFromNow, endOfDay, plural } from "./format.ts";

/** An expiry as picked in a form: "never", a number of days, or "pick" with a date. */
export interface ExpiryChoice {
	choice: string;
	date: string;
}

/** The moment to save, or undefined while no usable date is picked. */
export function expiryOf({ choice, date }: ExpiryChoice, now = Date.now()): number | null | undefined {
	if (choice === "never") return null;
	if (choice === "pick") {
		const at = endOfDay(date);
		return at !== null && at > now ? at : undefined;
	}
	const days = Number(choice);
	return Number.isInteger(days) && days > 0 ? daysFromNow(days, now) : undefined;
}

/** One sentence on what a new link will do, shown next to the button that makes it. */
export function describeLink(o: { password: boolean; google: boolean; expiry: ExpiryChoice }): string {
	const who = o.password ? "Anyone with the link and the password" : "Anyone with the link";
	const google = o.google && !o.password ? "on Google" : "not on Google";
	const { choice, date } = o.expiry;
	const at = choice === "pick" ? endOfDay(date) : null;
	const until =
		choice === "never"
			? "never expires"
			: choice !== "pick"
				? `expires in ${choice} ${choice === "1" ? "day" : "days"}`
				: at === null
					? "needs a date"
					: `works through ${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
	return `${who}, ${google}, ${until}.`;
}

/** What the scan held back: a new link, or an existing link on its way to another version. */
export interface HeldBack {
	version: number;
	/** Only for an existing link. Holding back its move changes nothing about the link itself. */
	link?: { version: number; state: ShareState };
}

export function describeHeldBack({ version, link }: HeldBack, count: number) {
	const contains = `contains ${plural(count, "thing", "things")} you may want to keep private.`;
	if (!link) {
		return {
			text: `The link is not public yet. v${version} ${contains}`,
			keep: "Keep it private",
			go: "Make it public anyway",
		};
	}
	const now =
		link.state === "live"
			? `This link is still public and still shows v${link.version}.`
			: `This link ${link.state === "off" ? "is off" : "has expired"} and is still set to v${link.version}.`;
	return {
		text: `${now} v${version} is not public through this link. It ${contains}`,
		keep: `Keep the link on v${link.version}`,
		go: `Move it to v${version} anyway`,
	};
}
