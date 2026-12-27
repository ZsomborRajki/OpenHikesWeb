import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, it, expect } from 'vitest';
import { previewAddress, publicKey, publicID, report, publication } from './publication.ts';
import { sample } from './publication.fixtures.ts';

describe('publications', () => {
	it('opens a preview only for a checked list or publication address', () => {
		const preview = (path: string) => previewAddress(new URL(path, 'http://localhost'));
		for (const path of ['/?community', '/trails?community#search=area', '/community/h-6f6c64'])
			expect(preview(path)).toBe(true);
		for (const path of [
			'/',
			'/trails',
			'/hikes/saved?community',
			'/community/h-ff',
			'/community/old',
			'/community/h-1',
			'/community/h-6f6c64?other',
			'/community/h-6f6c64/more'
		])
			expect(preview(path)).toBe(false);
	});
	it('encodes a canonical public name including slashes without putting user text into email headers', () => {
		for (const id of ['user/%?😃', 'x\n&bcc=somebody', '\uFEFFx', 'old']) {
			expect(publicID(publicKey(id))).toBe(id);
			const mail = new URL(report(en, id));
			expect(mail.searchParams.get('body')).toContain(publicKey(id));
			expect(mail.searchParams.has('bcc')).toBe(false);
		}
		expect(report(en, 'old', 'set')).toContain('set');
		for (const id of ['.', '..', '', 'x'.repeat(256), 'a\0b'])
			expect(publicID(publicKey(id))).toBeNull();
		expect(publicID('h-ff')).toBeNull();
	});
	it('uses the selected template and keeps canonical IDs inside the draft body', () => {
		const words = {
			...en,
			reportSubject: 'Signalement & aide',
			reportPhotosBody: '{set} · {id}\nDescription'
		};
		const mail = new URL(report(words, 'old', 'set_01'));
		expect(mail.searchParams.get('subject')).toBe(words.reportSubject);
		expect(mail.searchParams.get('body')).toBe('set_01 · h-6f6c64\nDescription');
	});
	it('checks the share, identity, author, day, coordinates and photo identifiers before display', () => {
		expect(publication('old', sample).listing.hikeDate).toBeNull();
		expect(
			publication('old', { ...sample, listing: { ...sample.listing, authorName: '' } }).listing
				.authorName
		).toBe('');
		expect(
			publication('old', { ...sample, listing: { ...sample.listing, authorName: ' ' } }).hike
				.sharedBy
		).toBeNull();
		expect(
			publication('old', { ...sample, listing: { ...sample.listing, authorName: 'Anonymous' } })
				.hike.sharedBy
		).toBe('Anonymous');
		expect(
			publication('old', {
				...sample,
				listing: { ...sample.listing, authorID: 'web-' + sample.listing.authorID }
			}).hike.title
		).toBe('Test trail');
		for (const listing of [
			{ id: 'wrong' },
			{ latitude: -91 },
			{ longitude: 181 },
			{ title: 'wrong' },
			{ authorID: '' },
			{ hikeDate: '2000-01-01' }
		])
			expect(() =>
				publication('old', { ...sample, listing: { ...sample.listing, ...listing } })
			).toThrow();
		expect(() => publication('old', { ...sample, document: {} })).toThrow();
		expect(() =>
			publication('old', {
				...sample,
				photos: {
					items: [{ ...sample.photos.items[0], id: 'https://example.invalid' }],
					next: null
				}
			})
		).toThrow();
	});
});
