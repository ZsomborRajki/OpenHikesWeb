import { describe, it, expect } from 'vitest';
import { aHike, TRAIL_TEXT, WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { walk } from './library.fixtures.ts';
import { publication, shareTextProblem } from './sharing.ts';

const privateChoices = { notes: false, times: false, credit: '' };
describe('The public copy', () => {
	it.each([WALK_TEXT, TRAIL_TEXT])(
		'matches the apps’ golden document when all fields are chosen',
		(text) => {
			const hike = aHike({}, text);
			const body = publication(
				{ ...walk(), ...hike },
				{ notes: true, times: true, credit: hike.sharedBy ?? '' }
			);
			expect(JSON.parse(body ?? 'null')).toEqual(JSON.parse(text));
		}
	);
	it('leaves out the original, origins, clocks, credits and both kinds of notes by default', () => {
		const hike = walk();
		const body = publication({ ...hike, original: hike }, privateChoices) ?? '';
		const parsed = parseShareDocument(body);
		expect(parsed.ok && parsed.hike).toMatchObject({
			notes: null,
			sharedBy: null,
			figures: { durationSeconds: null, movingSeconds: null }
		});
		expect(parsed.ok && parsed.hike.places.every((place) => place.note === null)).toBe(true);
		expect(body).not.toMatch(/lake.gpx|startsAt|analysis|original|Anna|inferred/);
		expect(parsed.ok && parsed.document.line.seconds).toBeNull();
	});
	it('thins long tracks on both sides of a pause without changing figures', () => {
		const route = Array.from({ length: 150001 }, (_, i) => ({
			latitude: i % 2 ? 40 : 45,
			longitude: 10,
			startsSegment: i === 50001
		}));
		const parsed = parseShareDocument(publication({ ...walk(), route }, privateChoices) ?? '');
		expect(parsed.ok && parsed.hike.figures.distanceMeters).toBe(walk().figures.distanceMeters);
		expect(parsed.ok && parsed.hike.route.find((p) => p.startsSegment)?.latitude).toBe(40);
	});
	it.each([
		[
			[0, 10, 8, 20],
			[0, 10, 10, 20]
		],
		[
			[50, undefined, 70],
			[0, 5, 20]
		],
		[
			[undefined, 5, undefined, 15, undefined],
			[0, 0, 4, 10, 10]
		]
	])('fills and rebases a GPX clock before preventing backwards times', (input, expected) => {
		const route = input.map((seconds, i) => ({
			latitude: 0,
			longitude: i * i,
			...(seconds === undefined ? {} : { seconds })
		}));
		const read = parseShareDocument(
			publication({ ...walk(), route }, { ...privateChoices, times: true }) ?? ''
		);
		expect(read.ok && read.hike.route.map((p) => p.seconds)).toEqual(expected);
		expect(read.ok && read.hike.figures).toEqual(walk().figures);
	});
	it('fills a gap across a pause without counting its jump', () => {
		const route = [
			{ latitude: 0, longitude: 0, seconds: 0 },
			{ latitude: 0, longitude: 1 },
			{ latitude: 0, longitude: 15, startsSegment: true },
			{ latitude: 0, longitude: 16, seconds: 20 }
		];
		const read = parseShareDocument(
			publication({ ...walk(), route }, { ...privateChoices, times: true }) ?? ''
		);
		expect(read.ok && read.hike.route.map((p) => p.seconds)).toEqual([0, 10, 10, 20]);
	});
	it('keeps both ends and the farthest point of each out-and-back run', () => {
		const route = Array.from({ length: 150001 }, (_, i) => ({
			latitude: 47,
			longitude: i === 75001 ? 19.02 : i === 149999 ? 19.04 : 19,
			startsSegment: i === 140000
		}));
		const read = parseShareDocument(publication({ ...walk(), route }, privateChoices) ?? '');
		expect(
			read.ok && read.hike.route.filter((p) => p.longitude !== 19).map((p) => p.longitude)
		).toEqual([19.02, 19.04]);
	});
	it('fills usable heights but leaves a backwards clock out', () => {
		const route = [
			{ latitude: 0, longitude: 1, seconds: 2, elevation: 1e308 },
			{ latitude: 1, longitude: 2, seconds: 1, elevation: 40 }
		];
		const read = parseShareDocument(
			publication({ ...walk(), route }, { ...privateChoices, times: true }) ?? ''
		);
		expect(read.ok && read.hike.route.map((p) => p.elevation)).toEqual([40, 40]);
		expect(read.ok && read.document.line.seconds).toBeNull();
	});
	it.each([
		['title', 512],
		['name', 512],
		['credit', 256],
		['notes', 16384],
		['note', 4096]
	] as const)('refuses %s only above its UTF-8 budget after trimming', (field, bytes) => {
		const hike = walk();
		function share(text: string) {
			const input = '\u0085 ' + text + ' \u2002';
			const places = hike.places.map((place) => ({
				...place,
				...(field === 'name' || field === 'note' ? { [field]: input } : {})
			}));
			const source = {
				...hike,
				places,
				...(field === 'title' || field === 'notes' ? { [field]: input } : {})
			};
			const options = { ...privateChoices, notes: true, credit: field === 'credit' ? input : '' };
			const body = publication(source, options);
			expect(shareTextProblem(source, options)).toBe(body === null ? field : null);
			return body;
		}
		// A flag occupies eight UTF-8 bytes but only one grapheme. Keep
		// even the over-budget sample well within the grapheme limit.
		const prefix = '🇭🇺'.repeat(bytes / 8 - 1);
		for (const length of [7, 8]) {
			const text = prefix + 'x'.repeat(length);
			const body = share(text);
			expect(body).not.toBeNull();
			const read = parseShareDocument(body ?? '');
			if (!read.ok) throw new Error('Rejected a fitting field');
			const sent =
				field === 'name' || field === 'note'
					? read.hike.places[0]?.[field]
					: read.hike[field === 'credit' ? 'sharedBy' : field];
			expect(sent).toBe(text);
		}
		expect(share(prefix + 'x'.repeat(9))).toBeNull();
		expect(share('x'.repeat(bytes / 4 + 1))).toBeNull();
		expect(share('\u001cName')).toBeNull();
		expect(share('Name\u001f')).toBeNull();
		expect(share('A\u001dB')).not.toBeNull();
	});
	it('ignores oversized notes when they are not sent', () => {
		const hike = walk();
		const notes = '🇭🇺'.repeat(4096);
		const places = hike.places.map((place) => ({ ...place, note: notes }));
		const read = parseShareDocument(publication({ ...hike, notes, places }, privateChoices) ?? '');
		expect(read.ok && read.hike.notes).toBeNull();
		expect(read.ok && read.hike.places.every((p) => p.note === null)).toBe(true);
	});
	it('rejects invalid numbers, oversized metadata and long names before uploading', () => {
		const hike = walk();
		const point = { latitude: 45, longitude: 10, seconds: 1e308 };
		expect(
			publication(
				{ ...hike, route: [{ ...point, seconds: 0 }, point] },
				{ ...privateChoices, times: true }
			)
		).toBeNull();
		expect(publication(hike, { ...privateChoices, credit: 'a'.repeat(65) })).toBeNull();
		expect(
			publication({ ...hike, notes: 'a'.repeat(524288) }, { ...privateChoices, notes: true })
		).toBeNull();
	});
});
