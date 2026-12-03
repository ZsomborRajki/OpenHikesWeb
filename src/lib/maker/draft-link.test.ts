import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { draftFragment, readDraftFragment, type DraftLink } from './draft-link.ts';

const STOPS: readonly Coordinate[] = [
	{ latitude: 47.577301, longitude: 12.951234 },
	{ latitude: 47.590512, longitude: 12.987099 },
	{ latitude: -33.9, longitude: -180 },
	{ latitude: 89.999999, longitude: 179.999999 }
];

function linkOf(stops: readonly Coordinate[], flags: Partial<DraftLink> = {}): DraftLink {
	return { stops, returnsToStart: false, followsPaths: true, startIsOpen: false, ...flags };
}

/** A stop every kilometer or so, in a wandering line, `count` of them, each at six decimals. */
function wandering(count: number): Coordinate[] {
	const micro = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
	return Array.from({ length: count }, (_, index) => ({
		latitude: micro(47.5 + Math.sin(index) * 0.01 + index * 0.005),
		longitude: micro(12.9 + Math.cos(index * 1.7) * 0.01)
	}));
}

describe('a drawing in a link', () => {
	it.each([
		['no flags', {}, '1..'],
		['a loop', { returnsToStart: true }, '1.l.'],
		['straight legs', { followsPaths: false }, '1.s.'],
		['a loop with straight legs', { returnsToStart: true, followsPaths: false }, '1.ls.']
	])('reads back what it wrote, with %s', (_, flags, prefix) => {
		const link = linkOf(STOPS, flags);
		const fragment = draftFragment(link);

		expect(fragment.startsWith(prefix)).toBe(true);
		expect(readDraftFragment(fragment)).toEqual({ ok: true, link });
		expect(readDraftFragment(`#${fragment}`)).toEqual({ ok: true, link });
	});

	it('reads back a lone stop that is the destination', () => {
		const link = linkOf(STOPS.slice(0, 1), { startIsOpen: true });

		expect(draftFragment(link)).toMatch(/^1\.o\./);
		expect(readDraftFragment(draftFragment(link))).toEqual({ ok: true, link });
	});

	it('writes nothing for an empty drawing, and reads nothing as one', () => {
		expect(draftFragment(linkOf([]))).toBe('');
		expect(readDraftFragment('')).toEqual({ ok: true, link: linkOf([]) });
		expect(readDraftFragment('#')).toEqual({ ok: true, link: linkOf([]) });
	});

	it('writes only characters no address bar or messenger escapes or cuts at', () => {
		const fragment = draftFragment(linkOf(wandering(100), { returnsToStart: true }));

		expect(fragment).toMatch(/^[A-Za-z0-9._-]+$/);
		expect(encodeURIComponent(fragment)).toBe(fragment);
	});

	it('keeps a hundred stops well under 2,000 characters', () => {
		const link = linkOf(wandering(100));
		const fragment = draftFragment(link);

		expect(fragment.length).toBeLessThan(2000);
		expect(readDraftFragment(fragment)).toEqual({ ok: true, link });
	});

	it('reads a fragment something on the way escaped', () => {
		const fragment = draftFragment(linkOf(STOPS));

		expect(readDraftFragment(fragment.replaceAll('-', '%2D').replaceAll('.', '%2E'))).toEqual(
			readDraftFragment(fragment)
		);
	});

	it.each([
		['another version', '2..ABCD'],
		['no version at all', 'hello'],
		['a stranger’s fragment', 'section-2'],
		['a version spelled out', 'v1..ABCD']
	])('says a fragment of %s is not one it reads', (_, fragment) => {
		expect(readDraftFragment(fragment)).toEqual({ ok: false, problem: 'unsupportedVersion' });
	});

	it.each([
		['no stops', '1..'],
		['a flag it does not know', '1.x.ABCD'],
		['a flag twice', '1.ll.ABCD'],
		['flags out of order', '1.sl.ABCD'],
		['a part too many', '1...ABCD'],
		['no parts after the version', '1'],
		['a character no digit is', '1..AB~CD'],
		['half a stop', `1..${draftFragment(linkOf(STOPS)).slice(3, 9)}`],
		['a stream that stops mid-number', '1..___'],
		[
			'a stop off the globe',
			`1..${draftFragment(
				linkOf([
					{ latitude: 0, longitude: 0 },
					{ latitude: 95, longitude: 0 }
				])
			).slice(3)}`
		],
		['a loop of two', `1.l.${draftFragment(linkOf(STOPS.slice(0, 2))).slice(3)}`],
		['an open start beside two stops', `1.o.${draftFragment(linkOf(STOPS.slice(0, 2))).slice(3)}`],
		['an escape that is broken', '1..AB%E0%A4%A']
	])('reads a fragment with %s as no drawing, and says it is malformed', (_, fragment) => {
		expect(readDraftFragment(fragment)).toEqual({ ok: false, problem: 'malformed' });
	});

	it('refuses more than 500 stops, however they are written', () => {
		const many = draftFragment(linkOf(wandering(501)));
		const long = `1..${'A'.repeat(1_000_000)}`;

		expect(readDraftFragment(draftFragment(linkOf(wandering(500)))).ok).toBe(true);
		expect(readDraftFragment(many)).toEqual({ ok: false, problem: 'tooManyStops' });
		expect(readDraftFragment(long)).toEqual({ ok: false, problem: 'tooManyStops' });
	});
});
