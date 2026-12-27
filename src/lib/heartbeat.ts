/** Finds connections that look open but are dead: every beat must be answered in time. */
export class Heartbeat {
	private deadline: ReturnType<typeof setTimeout> | undefined;

	constructor(
		private ping: () => void,
		private dead: () => void,
		private patience = 10_000,
	) {}

	beat() {
		if (this.deadline !== undefined) return;
		this.expect();
		this.ping();
	}

	/** Something must arrive soon, or the connection counts as dead. */
	expect() {
		clearTimeout(this.deadline);
		this.deadline = setTimeout(() => {
			this.deadline = undefined;
			this.dead();
		}, this.patience);
	}

	/** Any message proves the connection works. */
	heard() {
		clearTimeout(this.deadline);
		this.deadline = undefined;
	}
}

/** Refetch now and then in case an event was lost: often without a connection, rarely with one. */
export function refetchDue(connected: boolean, sinceMs: number): boolean {
	return sinceMs >= (connected ? 5 * 60_000 : 60_000);
}
