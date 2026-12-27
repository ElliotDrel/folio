// Pure logic of the owner's app. None of it touches the browser, so it runs here too.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { endOfDay, fullLoad, safeNext, snippetParts } from "../src/lib/format.ts";
import { Heartbeat, refetchDue } from "../src/lib/heartbeat.ts";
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
