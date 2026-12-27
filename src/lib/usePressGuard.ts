import { useLayoutEffect, useState } from "react";
import { PressGuard } from "./guard.ts";

/** Returns a check for presses. `shown` is everything the owner should have seen before pressing. */
export function usePressGuard(shown: string, wait = 600): (e: { timeStamp: number }) => boolean {
	const [guard] = useState(() => new PressGuard(wait));
	// biome-ignore lint/correctness/useExhaustiveDependencies: a change in what is shown starts the wait.
	useLayoutEffect(() => {
		guard.changed();
		// The second frame only starts once the first one, with the change in it, was drawn.
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => guard.painted(performance.now()));
		});
		return () => cancelAnimationFrame(frame);
	}, [guard, shown]);
	return (e) => guard.allows(e.timeStamp);
}
