import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { LiveEvent } from "../../shared/types.ts";
import { Heartbeat, refetchDue } from "./heartbeat.ts";

/** "resync" means events may have been missed, so refetch whatever is on screen. */
export type FolioEvent = LiveEvent | { type: "resync" };

export interface LiveSocket {
	onmessage: ((e: MessageEvent) => void) | null;
	onclose: (() => void) | null;
	send(data: string): void;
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

const PING_MS = 30_000;

const listeners = new Set<(e: FolioEvent) => void>();
const statusListeners = new Set<() => void>();
let status: "connecting" | "open" | "down" = "connecting";
let socket: LiveSocket | null = null;
let running = false;
let failures = 0;
let everOpened = false;
let refetchedAt = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let pingTimer: ReturnType<typeof setInterval> | undefined;

const heartbeat = new Heartbeat(
	() => socket?.send("ping"),
	() => {
		drop();
		failed();
	},
);

/** Also used by this tab to tell its other parts about a change it just made. */
export function emit(e: FolioEvent) {
	if (e.type === "resync") refetchedAt = Date.now();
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
	heartbeat.expect();
	s.onmessage = (m) => {
		if (socket !== s || typeof m.data !== "string") return;
		heartbeat.heard();
		if (m.data === "pong") return;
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
		heartbeat.heard();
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
	heartbeat.heard();
	s?.close();
}

function onVisible() {
	if (document.visibilityState === "hidden") return;
	// A socket that slept can look open and be dead.
	if (status === "open") heartbeat.beat();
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
	refetchedAt = Date.now();
	pingTimer = setInterval(() => {
		if (document.visibilityState !== "visible") return;
		const open = status === "open";
		if (open) heartbeat.beat();
		if (refetchDue(open, Date.now() - refetchedAt)) emit({ type: "resync" });
	}, PING_MS);
}

export function stopLive() {
	running = false;
	clearTimeout(retryTimer);
	clearInterval(pingTimer);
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
