import { describe, expect, it } from 'vitest';
import { MinHeap } from './min-heap.ts';

function drained<Item>(heap: MinHeap<Item>): Item[] {
	const items: Item[] = [];
	for (let item = heap.pop(); item !== undefined; item = heap.pop()) items.push(item);
	return items;
}

describe('MinHeap', () => {
	it('gives out the least first, however the items went in', () => {
		const heap = new MinHeap<number>((first, second) => first < second);
		for (const value of [5, 3, 8, 1, 9, 2, 7, 1, 6, 4]) heap.push(value);

		expect(heap.size).toBe(10);
		expect(drained(heap)).toEqual([1, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		expect(heap.size).toBe(0);
	});

	it('breaks ties as it is told', () => {
		const heap = new MinHeap<{ length: number; start: number }>(
			(first, second) =>
				first.length < second.length ||
				(first.length === second.length && first.start < second.start)
		);
		for (const start of [4, 0, 3, 1, 2]) heap.push({ length: 100, start });
		heap.push({ length: 50, start: 9 });

		expect(drained(heap).map((item) => item.start)).toEqual([9, 0, 1, 2, 3, 4]);
	});

	it('has nothing to give when it is empty', () => {
		expect(new MinHeap<number>((first, second) => first < second).pop()).toBeUndefined();
	});

	it('keeps order through pushes between pops', () => {
		const heap = new MinHeap<number>((first, second) => first < second);
		const taken: number[] = [];
		for (let value = 0; value < 200; value++) {
			heap.push((value * 37) % 101);
			if (value % 3 === 0) taken.push(heap.pop() ?? -1);
		}
		const rest = drained(heap);

		expect(rest).toEqual([...rest].sort((first, second) => first - second));
		expect(taken.length + rest.length).toBe(200);
	});
});
