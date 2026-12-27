/** Sends one write at a time for each key, in the order they were made. */
export class WriteQueue {
	private tails = new Map<string, Promise<unknown>>();

	/**
	 * Settles for the newest write only: its answer, or the first failure in its line. An older write
	 * gives undefined, because its answer is already out of date. A failure skips the writes behind it.
	 */
	async run<T>(key: string, write: () => Promise<T>): Promise<T | undefined> {
		const mine = (this.tails.get(key) ?? Promise.resolve()).then(write);
		this.tails.set(key, mine);
		const newest = () => this.tails.get(key) === mine;
		try {
			const saved = await mine;
			return newest() ? saved : undefined;
		} catch (e) {
			if (newest()) throw e;
			return undefined;
		} finally {
			if (newest()) this.tails.delete(key);
		}
	}
}
