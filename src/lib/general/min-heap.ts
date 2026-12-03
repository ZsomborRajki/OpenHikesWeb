//
// A binary heap: the least item first, in logarithmic time.
//
// For a measurement that keeps taking the least of many changing items, as
// steepness takes the shortest stretch over and over and the leg router the
// nearest node: searching them all each time is quadratic, and a recording or
// a region of trails can have thousands.
//

export class MinHeap<Item> {
	readonly #items: Item[] = [];
	readonly #isBefore: (first: Item, second: Item) => boolean;

	/** `isBefore` says whether `first` comes out ahead of `second`. */
	constructor(isBefore: (first: Item, second: Item) => boolean) {
		this.#isBefore = isBefore;
	}

	get size(): number {
		return this.#items.length;
	}

	push(item: Item): void {
		const items = this.#items;
		items.push(item);
		let index = items.length - 1;
		while (index > 0) {
			const parent = (index - 1) >> 1;
			if (!this.#comesFirst(index, parent)) break;
			this.#swap(index, parent);
			index = parent;
		}
	}

	/** Takes out the least item, or answers `undefined` when there is none. */
	pop(): Item | undefined {
		const items = this.#items;
		const least = items[0];
		const last = items.pop();
		if (items.length === 0 || last === undefined) return least;
		items[0] = last;
		let index = 0;
		for (;;) {
			const left = 2 * index + 1;
			const right = left + 1;
			let first = index;
			if (left < items.length && this.#comesFirst(left, first)) first = left;
			if (right < items.length && this.#comesFirst(right, first)) first = right;
			if (first === index) return least;
			this.#swap(index, first);
			index = first;
		}
	}

	#comesFirst(index: number, other: number): boolean {
		const [item, otherItem] = [this.#items[index], this.#items[other]];
		return item !== undefined && otherItem !== undefined && this.#isBefore(item, otherItem);
	}

	#swap(index: number, other: number): void {
		const items = this.#items;
		const item = items[index];
		const otherItem = items[other];
		if (item !== undefined && otherItem !== undefined) {
			items[index] = otherItem;
			items[other] = item;
		}
	}
}
