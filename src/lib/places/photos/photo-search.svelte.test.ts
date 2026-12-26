import { describe, it, expect } from 'vitest';
import { PhotoSearch } from './photo-search.svelte.ts';
describe('Explicit area requests', () => {
	it('remembers the last eight areas across filters and forgets them on reload', () => {
		const search = new PhotoSearch();
		search.request('first');
		expect(search.requested('first&loops=1')).toBe(search.requested('first'));
		expect(new PhotoSearch().requested('first')).toBeUndefined();
		for (let i = 0; i < 8; i++) search.request(String(i));
		expect(search.requested('first')).toBeUndefined();
		expect(search.requested('0')).toBeDefined();
	});
});
