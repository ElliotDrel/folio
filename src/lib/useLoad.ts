import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { isAbort } from "./api.ts";

export interface Loaded<T> {
	data: T | null;
	error: unknown;
	/** Refetch and keep showing what is there until the answer arrives. */
	reload: () => void;
	/** Put in a newer value, such as the answer to a change. Beats any fetch still in flight. */
	set: (next: T | ((prev: T) => T)) => void;
}

export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
	const [data, setData] = useState<T | null>(null);
	const [error, setError] = useState<unknown>(null);
	const running = useRef<AbortController | null>(null);
	const fetcher = useEffectEvent(load);

	const run = useEffectEvent(async () => {
		running.current?.abort();
		const ctl = new AbortController();
		running.current = ctl;
		try {
			const next = await fetcher(ctl.signal);
			if (running.current !== ctl) return;
			setData(next);
			setError(null);
		} catch (e) {
			if (running.current !== ctl || isAbort(e)) return;
			setError(e);
		}
		if (running.current === ctl) running.current = null;
	});

	const [tick, setTick] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tick is the signal to fetch again.
	useEffect(() => {
		void run();
	}, [tick]);
	useEffect(() => () => running.current?.abort(), []);

	const reload = useCallback(() => setTick((t) => t + 1), []);
	const set = useCallback((next: T | ((prev: T) => T)) => {
		setData((prev) => {
			if (typeof next !== "function") return next;
			return prev === null ? prev : (next as (prev: T) => T)(prev);
		});
		// An answer already on its way may be older than this change.
		if (running.current) {
			running.current.abort();
			setTick((t) => t + 1);
		}
	}, []);

	return { data, error, reload, set };
}
