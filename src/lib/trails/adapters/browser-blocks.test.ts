// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Blocks } from '../published/blocks.svelte.ts';
import { browserBlocks } from './browser-blocks.ts';

const person = { authorID: 'a'.repeat(64), authorName: '<b>Hiker</b>' };
const other = { ...person, authorID: 'b'.repeat(64) };
describe('blocked authors', () => {
	it('persists only names and blocking identifiers, observes other tabs and fails closed on damage', () => {
		const list = new Blocks(browserBlocks);
		const stop = list.watch();
		list.change({ ...person }, true);
		expect(list.allows(other)).toBe(true);
		expect(new Blocks(browserBlocks).allows(person)).toBe(false);
		const key = Object.keys(localStorage)[0] ?? 'missing';
		expect(localStorage.getItem(key)).toBe(JSON.stringify(person));
		localStorage.setItem(key, JSON.stringify(other));
		window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
		expect(list.unreadable).toBe(false);
		window.dispatchEvent(new StorageEvent('storage', { key }));
		expect(list.unreadable).toBe(true);
		expect(list.allows(other)).toBe(false);
		localStorage.clear();
		window.dispatchEvent(new StorageEvent('storage'));
		expect(list.allows(person)).toBe(true);
		list.change(other, true);
		list.change(other, false);
		expect(localStorage.length).toBe(0);
		stop();
	});
	it('stores a missing credit without any translated display name', () => {
		const list = new Blocks(browserBlocks);
		list.change({ ...person, authorName: '' }, true);
		expect(new Blocks(browserBlocks).people).toEqual([{ ...person, authorName: '' }]);
		list.change(person, false);
	});
	it('keeps a failed block in this tab and refuses to pretend a saved block was lifted', () => {
		const list = new Blocks({
			...browserBlocks,
			read: () => [other],
			write: () => {
				throw new Error('Full');
			}
		});
		list.change(person, true);
		expect(list.failed).toBe(true);
		expect(list.allows(person)).toBe(false);
		list.change(person, false);
		expect(list.allows(person)).toBe(true);
		list.change(other, false);
		expect(list.allows(other)).toBe(false);
	});
});
