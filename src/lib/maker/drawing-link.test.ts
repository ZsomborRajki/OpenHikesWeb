import { describe, expect, it } from 'vitest';
import { ridge } from '#lib/routing/trail-stroke.fixtures.ts';
import { KINDS } from '#lib/places/place-square.ts';
import { MAX_INTERIOR, drawingFragment, readDrawing } from './drawing-link.ts';
import { EMPTY_DRAFT } from './trail-draft.ts';
import { placeTrace } from './trail-trace-plan.ts';
import { draftFragment } from './draft-link.ts';

const first = ridge(47.718),
	middle = ridge(47.722),
	last = ridge(47.726);
const points = [first, middle, last];
let id = 0;
function newId() {
	return String(++id);
}
function corrupt(body: string) {
	let value = 2166136261;
	for (let i = 0; i < body.length; i++) value = Math.imul(value ^ body.charCodeAt(i), 16777619);
	return body + '.' + (value >>> 0).toString(36);
}

describe('a drawn shape in the address', () => {
	const named = placeTrace(
		EMPTY_DRAFT,
		{ coordinates: points, reach: 40 },
		{
			pieces: [{ matched: true, coordinates: points }],
			incomplete: false,
			passed: [
				{
					meters: 445,
					off: 2,
					place: {
						...middle,
						name: 'Hut',
						id: '1',
						kind: KINDS[0],
						tags: new Map(),
						box: { north: 48, south: 47, west: 12, east: 13 }
					}
				}
			]
		},
		newId
	);
	const valid = drawingFragment(named);
	it('keeps only the place and line coordinates, with no text', () => {
		expect(valid.startsWith('2.1..')).toBe(true);
		expect(valid).not.toContain('Hut');
		const read = readDrawing('#' + valid.replaceAll('.', '%2E'), newId);
		if (!read.ok) throw new Error('Unreadable drawing');
		expect(read.draft.stops[1]?.placeAt).toEqual(middle);
		expect(drawingFragment(read.draft)).toBe(valid);
	});
	it('rejects truncation at every character, broken escapes and oversized fragments', () => {
		for (let i = 1; i < valid.length; i++)
			expect(readDrawing(valid.slice(0, i), newId).ok).toBe(false);
		for (const bad of [
			'2.%',
			'2.' + 'A'.repeat(100000),
			valid.replace('2.1', '2.3'),
			valid + 'A'
		]) {
			expect(readDrawing(bad, newId).ok).toBe(false);
		}
	});
	it('bounds every part and checks flags, fields and coordinates even with a valid checksum', () => {
		const prefix = '2.' + draftFragment({ ...EMPTY_DRAFT, stops: [first, last] }) + '.';
		for (const bad of [
			'0.',
			'x..',
			'0*..',
			'0_..',
			'0A..',
			'0AA.AA.A',
			'0AA..AAAA',
			'0' + 'AA'.repeat(MAX_INTERIOR + 1) + '..',
			'..'
		]) {
			expect(readDrawing(corrupt(prefix + bad), newId).ok).toBe(false);
		}
	});
});
