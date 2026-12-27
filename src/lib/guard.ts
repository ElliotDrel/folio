/**
 * Pages are not trusted and decide when some of Folio's buttons appear, where, and with what text. A page
 * could change them right as the owner presses. So a press only counts once everything has been on
 * screen, unchanged, for a moment. A press that comes too early starts the wait again, which also
 * stops a game that makes people tap fast.
 */
export class PressGuard {
	private since: number | null = null;
	private readonly wait: number;
	constructor(wait: number) {
		this.wait = wait;
	}
	changed() {
		this.since = null;
	}
	painted(now: number) {
		this.since = now;
	}
	/** `at` is when the press happened, not when the code for it got to run. */
	allows(at: number): boolean {
		if (this.since === null) return false;
		if (at - this.since >= this.wait) return true;
		this.since = Math.max(this.since, at);
		return false;
	}
}
