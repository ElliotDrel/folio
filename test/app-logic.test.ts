// Pure logic of the owner's app. None of it touches the browser, so it runs here too.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_ANSWERS, MAX_QUOTE, readBridge } from "../src/lib/bridge.ts";
import { endOfDay, fullLoad, safeNext, snippetParts } from "../src/lib/format.ts";
import { PressGuard } from "../src/lib/guard.ts";
import { Heartbeat, refetchDue } from "../src/lib/heartbeat.ts";
import { isInView, placeAt } from "../src/lib/place.ts";
import { WriteQueue } from "../src/lib/queue.ts";
import { describeHeldBack, describeLink, expiryOf } from "../src/lib/share.ts";

const site = "https://folio.example";

it("only returns to paths on this site after sign-in", () => {
	for (const good of ["/", "/abcdefghij/v3", "/authorize?a=1&b=%2F%2Fx", "/?q=a+b#top"])
		expect(safeNext(good)).toBe(good);
	const bad = [
		null,
		"",
		"settings",
		"https://evil.example/",
		"//evil.example/raw",
		"/\\evil.example/raw",
		"/.//evil.example/raw",
		"/x/..//evil.example/raw",
		"/%2e//evil.example/raw",
		"/\t/evil.example/raw",
		"/login?next=/",
		"/setup",
	];
	for (const next of bad) expect(safeNext(next), String(next)).toBe("/");
});

it("loads consent and raw files from the server, and only from this site", () => {
	expect(fullLoad("/authorize?client_id=a%20b", site)).toBe(`${site}/authorize?client_id=a%20b`);
	expect(fullLoad("/abcdefghij/raw", site)).toBe(`${site}/abcdefghij/raw`);
	expect(fullLoad("/abcdefghij/v2/md?x=1", site)).toBe(`${site}/abcdefghij/v2/md?x=1`);
	for (const path of ["/", "/abcdefghij", "/settings", "/authorized", "//evil.example/raw", "/\\evil.example/raw"])
		expect(fullLoad(path, site), path).toBeNull();
});

it("splits snippets on their marks and drops stray ones", () => {
	expect(snippetParts("a \u0001b\u0002 c \u0001d")).toEqual(["a ", "b", " c ", "d"]);
	expect(snippetParts("\u0001b\u0002")).toEqual(["", "b"]);
	expect(snippetParts("a\u0002b")).toEqual(["ab"]);
});

it("turns a picked expiry into a time, or nothing while it is unusable", () => {
	const now = new Date(2026, 11, 27, 12).getTime();
	expect(expiryOf({ choice: "never", date: "" }, now)).toBeNull();
	expect(expiryOf({ choice: "7", date: "" }, now)).toBe(now + 7 * 86_400_000);
	expect(expiryOf({ choice: "pick", date: "2026-12-27" }, now)).toBe(endOfDay("2026-12-27"));
	for (const v of [
		{ choice: "pick", date: "" },
		{ choice: "pick", date: "2026-12-26" },
		{ choice: "current", date: "" },
	])
		expect(expiryOf(v, now)).toBeUndefined();
});

it("says what a new link will do", () => {
	const expiry = { choice: "never", date: "2027-01-05" };
	expect(describeLink({ password: false, google: true, expiry })).toBe(
		"Anyone with the link, on Google, never expires.",
	);
	expect(describeLink({ password: true, google: true, expiry: { ...expiry, choice: "1" } })).toBe(
		"Anyone with the link and the password, not on Google, expires in 1 day.",
	);
	expect(describeLink({ password: false, google: false, expiry: { ...expiry, choice: "pick" } })).toBe(
		"Anyone with the link, not on Google, works through Jan 5, 2027.",
	);
});

it("never calls a link private when only its move was held back", () => {
	expect(describeHeldBack({ version: 7 }, 1)).toEqual({
		text: "The link is not public yet. v7 contains 1 thing you may want to keep private.",
		keep: "Keep it private",
		go: "Make it public anyway",
	});
	const move = describeHeldBack({ version: 7, link: { version: 4, state: "live" } }, 2);
	expect(move).toEqual({
		text: "This link is still public and still shows v4. v7 is not public through this link. It contains 2 things you may want to keep private.",
		keep: "Keep the link on v4",
		go: "Move it to v7 anyway",
	});
	const off = describeHeldBack({ version: 7, link: { version: 4, state: "off" } }, 2);
	expect(off.text).toMatch(/^This link is off and is still set to v4\./);
});

it("sends writes for one key in order and answers only for the newest", async () => {
	const queue = new WriteQueue();
	const log: string[] = [];
	const write = (name: string, ms: number) => async () => {
		log.push(`start ${name}`);
		await new Promise((r) => setTimeout(r, ms));
		log.push(`end ${name}`);
		return name;
	};
	const results = await Promise.all([
		queue.run("a", write("a1", 20)),
		queue.run("a", write("a2", 1)),
		queue.run("b", write("b1", 1)),
	]);
	expect(results).toEqual([undefined, "a2", "b1"]);
	expect(log.indexOf("start a2")).toBeGreaterThan(log.indexOf("end a1"));
	expect(log.indexOf("end b1")).toBeLessThan(log.indexOf("end a1"));
});

it("skips the writes behind a failure, reports it once, then works again", async () => {
	const queue = new WriteQueue();
	const second = vi.fn(async () => "never");
	const first = queue.run("a", () => Promise.reject(new Error("no")));
	const last = queue.run("a", second);
	await expect(last).rejects.toThrow("no");
	expect(await first).toBeUndefined();
	expect(second).not.toHaveBeenCalled();
	expect(await queue.run("a", async () => "yes")).toBe("yes");
});

const rect = { x: 10, y: 20, width: 300, height: 40 };

it("drops messages from a page that are not in the protocol", () => {
	for (const data of [
		null,
		1,
		"send",
		{},
		{ folio: "send" },
		{ folio: "comment", text: "x" },
		{ folio: "answers", text: {} },
		{ folio: "answers", pending: true },
		{ folio: "selection" },
		{ folio: "scroll", y: Number.NaN },
	])
		expect(readBridge(data), JSON.stringify(data)).toBeNull();
	expect(readBridge({ folio: "answers", text: "A", send: true })).toEqual({ folio: "answers", text: "A" });
});

it("needs a sound place for a selection", () => {
	expect(readBridge({ folio: "selection", text: " a ", rect: { ...rect, extra: 1 } })).toEqual({
		folio: "selection",
		text: "a",
		rect,
	});
	const nothing = { folio: "selection", text: "", rect: null };
	for (const bad of [
		undefined,
		null,
		[],
		{ ...rect, x: "1" },
		{ ...rect, y: Number.NaN },
		{ ...rect, x: Number.POSITIVE_INFINITY },
		{ ...rect, width: -1 },
		{ ...rect, height: 1e300 },
	])
		expect(readBridge({ folio: "selection", text: "a", rect: bad })).toEqual(nothing);
	expect(readBridge({ folio: "selection", text: "\u200b", rect })).toEqual(nothing);
});

it("shows everything a page puts in a comment, up to a limit", () => {
	const answer = (text: string) => (readBridge({ folio: "answers", text }) as { text: string }).text;
	expect(answer("a\u202eb\u200bc\u{e0041}\u0007d\u00ad")).toBe("abcd");
	expect(answer(`a${"\n \u200b".repeat(300)}\r\nb`)).toBe("a\n\nb");
	expect(answer("1. Which? A\n\tNote")).toBe("1. Which? A\n\tNote");
	expect(answer("👩\u200d💻 ❤\ufe0f é 日本")).toBe("👩\u200d💻 ❤\ufe0f é 日本");
	expect(answer("x".repeat(MAX_ANSWERS + 5))).toHaveLength(MAX_ANSWERS);
	const long = readBridge({ folio: "selection", text: "x".repeat(MAX_QUOTE + 5), rect });
	expect(long).toMatchObject({ text: "x".repeat(MAX_QUOTE) });
});

it("ignores a press until the text was on screen for a moment", () => {
	const guard = new PressGuard(600);
	expect(guard.allows(1_000_000)).toBe(false);
	guard.painted(1000);
	expect(guard.allows(1500)).toBe(false);
	// The early press at 1500 started the wait again.
	expect(guard.allows(1700)).toBe(false);
	expect(guard.allows(2300)).toBe(true);
	guard.changed();
	expect(guard.allows(9000)).toBe(false);
	guard.painted(9000);
	// A press from before the change, handled late.
	expect(guard.allows(8990)).toBe(false);
	expect(guard.allows(9600)).toBe(true);
});

it("keeps the comment button beside the selection and on screen", () => {
	const area = { width: 390, height: 700 };
	const size = { width: 120, height: 44 };
	const at = (x: number, y: number, touch = false) => placeAt({ x, y, width: 100, height: 20 }, size, area, touch);
	expect(at(50, 300)).toEqual({ left: 50, top: 248 });
	expect(at(50, 300, true)).toEqual({ left: 50, top: 352 });
	// No room above, so below. No room below on a phone, so as low as it goes.
	expect(at(50, 10)).toEqual({ left: 50, top: 38 });
	expect(at(50, 670, true)).toEqual({ left: 50, top: 648 });
	expect(at(380, 300).left).toBe(262);
	expect(at(-50, 300).left).toBe(8);
	const all = { x: 0, y: -100, width: 390, height: 5000 };
	expect(placeAt(all, size, area, false)).toEqual({ left: 8, top: 8 });
	expect(isInView(all, area)).toBe(true);
	expect(isInView({ x: 0, y: -100, width: 50, height: 20 }, area)).toBe(false);
	expect(isInView({ x: 0, y: 700, width: 50, height: 20 }, area)).toBe(false);
});

it("refetches rarely while connected and often while not", () => {
	expect([refetchDue(true, 299_000), refetchDue(true, 300_000)]).toEqual([false, true]);
	expect([refetchDue(false, 59_000), refetchDue(false, 60_000)]).toEqual([false, true]);
});

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

it("calls a connection dead only when a beat goes unanswered", () => {
	const ping = vi.fn();
	const dead = vi.fn();
	const heart = new Heartbeat(ping, dead);
	heart.beat();
	vi.advanceTimersByTime(9_000);
	heart.heard();
	vi.advanceTimersByTime(60_000);
	expect(dead).not.toHaveBeenCalled();
	heart.beat();
	vi.advanceTimersByTime(6_000);
	// A second beat must not push the deadline back.
	heart.beat();
	expect(ping).toHaveBeenCalledTimes(2);
	vi.advanceTimersByTime(4_500);
	expect(dead).toHaveBeenCalledTimes(1);
});
