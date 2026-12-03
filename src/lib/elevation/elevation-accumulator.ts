//
// What a line climbs and drops, counted as the iOS app counts it on the
// phone and the watch alike (ElevationAccumulator.swift), so a line climbs
// the same on both.
//
// A climb is counted in runs, not in steps: a run goes on until the height
// turns back by 3 m, and only then is it committed. Without that every wobble
// of a reading is a hill: a thousand readings jittering by a meter about one
// height would add up to a mountain, and the longer the line the more wrong.
// The run in progress counts at once, so a line that ends on its way up has
// climbed.
//

/** How far a height has to turn back before the run it interrupts counts (ElevationAccumulator.swift:41). */
const REVERSAL_THRESHOLD_METERS = 3;

export class ElevationAccumulator {
	#count = 0;
	#minimum: number | null = null;
	#maximum: number | null = null;
	#committedGain = 0;
	#committedLoss = 0;
	/** Where the run in progress started, and the furthest it has reached. */
	#anchor: number | null = null;
	#extreme: number | null = null;

	/** How many heights were taken in. */
	get count(): number {
		return this.#count;
	}

	get minimumMeters(): number | null {
		return this.#minimum;
	}

	get maximumMeters(): number | null {
		return this.#maximum;
	}

	/** Meters climbed, the run in progress included. */
	get gainMeters(): number {
		const [anchor, extreme] = [this.#anchor, this.#extreme];
		if (anchor === null || extreme === null || !(extreme > anchor)) return this.#committedGain;
		return this.#committedGain + (extreme - anchor);
	}

	/** Meters dropped, the run in progress included. */
	get lossMeters(): number {
		const [anchor, extreme] = [this.#anchor, this.#extreme];
		if (anchor === null || extreme === null || !(extreme < anchor)) return this.#committedLoss;
		return this.#committedLoss + (anchor - extreme);
	}

	/** Whether a climb means anything yet: one height is a place, not a change. */
	get hasChange(): boolean {
		return this.#count > 1;
	}

	/**
	 * Takes one height in. One that is not a number is passed over, and the
	 * next is compared with the last that was.
	 */
	record(height: number | null | undefined): void {
		if (height === null || height === undefined || !Number.isFinite(height)) return;
		this.#count += 1;
		this.#minimum = Math.min(this.#minimum ?? height, height);
		this.#maximum = Math.max(this.#maximum ?? height, height);
		const [anchor, extreme] = [this.#anchor, this.#extreme];
		if (anchor === null || extreme === null) {
			this.#anchor = height;
			this.#extreme = height;
		} else if (extreme >= anchor) {
			this.#climb(anchor, extreme, height);
		} else {
			this.#drop(anchor, extreme, height);
		}
	}

	/**
	 * Closes the run in progress, as a pause does: the rise from the last
	 * height before it to the first after it is not ground anyone walked, so
	 * the next height starts a run of its own (ElevationAccumulator.swift:110-115).
	 */
	endRun(): void {
		this.#committedGain = this.gainMeters;
		this.#committedLoss = this.lossMeters;
		this.#anchor = null;
		this.#extreme = null;
	}

	#climb(anchor: number, extreme: number, height: number): void {
		if (height > extreme) {
			this.#extreme = height;
		} else if (extreme - height >= REVERSAL_THRESHOLD_METERS) {
			this.#committedGain += extreme - anchor;
			this.#anchor = extreme;
			this.#extreme = height;
		}
	}

	#drop(anchor: number, extreme: number, height: number): void {
		if (height < extreme) {
			this.#extreme = height;
		} else if (height - extreme >= REVERSAL_THRESHOLD_METERS) {
			this.#committedLoss += anchor - extreme;
			this.#anchor = extreme;
			this.#extreme = height;
		}
	}
}
