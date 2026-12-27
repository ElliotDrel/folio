import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { LiveEvent } from "../../shared/types.ts";

/** "resync" means events may have been missed, so refetch whatever is on screen. */
export type FolioEvent = LiveEvent | { type: "resync" };

export interface LiveSocket {
	onmessage: ((e: MessageEvent) => void) | null;
	onclose: (() => void) | null;
	close(): void;
}

let openSocket = (): LiveSocket => {
	const url = new URL("/api/live", location.href);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	return new WebSocket(url) as LiveSocket;
};
/** Development only: src/dev swaps in a fake socket. */
export function setSocketFactory(fn: () => LiveSocket) {
	openSocket = fn;
}

const POLL_MS = 60_000;
const STALE_AFTER_MS = 5 * 60_000;

const listeners = new Set<(e: FolioEvent) => void>();
const statusListeners = new Set<() => void>();
let status: "connecting" | "open" | "down" = "connecting";
let socket: LiveSocket | null = null;
let running = false;
let failures = 0;
let everOpened = false;
let hiddenAt = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;

/** Also used by this tab to tell its other parts about a change it just made. */
export function emit(e: FolioEvent) {
	for (const fn of [...listeners]) fn(e);
}

function setStatus(next: typeof status) {
	if (status === next) return;
	status = next;
	for (const fn of statusListeners) fn();
}

/** 1s, 2s, 4s and so on up to 30s, with some spread so tabs do not reconnect together. */
export function retryDelay(failed: number, random = Math.random()): number {
	return Math.min(30_000, 1000 * 2 ** Math.max(0, failed - 1)) * (0.75 + random * 0.5);
}

function connect() {
	clearTimeout(retryTimer);
	if (!running || socket) return;
	let s: LiveSocket;
	try {
		s = openSocket();
	} catch {
		return failed();
	}
	socket = s;
	s.onmessage = (m) => {
		if (socket !== s || typeof m.data !== "string") return;
		let e: LiveEvent;
		try {
			e = JSON.parse(m.data) as LiveEvent;
		} catch {
			return;
		}
		if (e.type === "welcome") {
			failures = 0;
			setStatus("open");
			if (everOpened) emit({ type: "resync" });
			everOpened = true;
			return;
		}
		emit(e);
	};
	s.onclose = () => {
		if (socket !== s) return;
		socket = null;
		failed();
	};
}

function failed() {
	failures++;
	// Events can be missed from the first drop, so the next welcome must refetch.
	everOpened = true;
	setStatus(failures >= 3 ? "down" : "connecting");
	retryTimer = setTimeout(connect, retryDelay(failures));
}

function drop() {
	const s = socket;
	socket = null;
	s?.close();
}

function onVisible() {
	if (document.visibilityState === "hidden") {
		hiddenAt = Date.now();
		return;
	}
	// A socket that slept for a long time can look open and be dead.
	if (hiddenAt && Date.now() - hiddenAt > STALE_AFTER_MS) drop();
	connect();
	emit({ type: "resync" });
}

function onOnline() {
	drop();
	failures = 0;
	connect();
	emit({ type: "resync" });
}

export function startLive() {
	if (running) return;
	running = true;
	connect();
	document.addEventListener("visibilitychange", onVisible);
	window.addEventListener("online", onOnline);
	pollTimer = setInterval(() => {
		if (status !== "open" && document.visibilityState === "visible") emit({ type: "resync" });
	}, POLL_MS);
}

export function stopLive() {
	running = false;
	clearTimeout(retryTimer);
	clearInterval(pollTimer);
	document.removeEventListener("visibilitychange", onVisible);
	window.removeEventListener("online", onOnline);
	drop();
	failures = 0;
	everOpened = false;
	setStatus("connecting");
}

export function useLive(fn: (e: FolioEvent) => void) {
	const handler = useEffectEvent(fn);
	useEffect(() => {
		const listener = (e: FolioEvent) => handler(e);
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}, []);
}

export function useLiveStatus() {
	return useSyncExternalStore(
		(fn) => {
			statusListeners.add(fn);
			return () => statusListeners.delete(fn);
		},
		() => status,
	);
}
