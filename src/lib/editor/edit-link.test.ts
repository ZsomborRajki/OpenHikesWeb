import { describe, expect, it } from 'vitest';
import { encodeIntegers, toLinkDigits } from '#lib/hikes/polyline.ts';
import {
	editFragment,
	readEditFragment,
	type EditLink,
	type EditLinkProblem
} from './edit-link.ts';
import {
	beginningStretch,
	currentCuts,
	makingStep,
	movingCut,
	openedSession,
	stepStretch,
	type Cuts
} from './edit-session.ts';
import { DETOUR, LINE, made, some, STEP } from './route-edit.fixtures.ts';
import { routePath, type RouteStep } from './route-steps.ts';

const NO_CUTS: Cuts = { stretch: { from: 0, to: Infinity }, pauses: 0 };

const EVERY_STEP: RouteStep[] = [
	{ kind: 'trim', stretch: { from: 123.457, to: Infinity }, endPauses: 2 },
	{ kind: 'replace', stretch: { from: 100.5, to: 400 }, path: routePath(DETOUR) },
	{ kind: 'replace', stretch: { from: 0, to: Infinity }, path: [] },
	{ kind: 'pause', stretch: { from: 500, to: 600 } },
	{ kind: 'reverse' },
	{ kind: 'startAt', meters: 120.001 },
	{ kind: 'closeLoop', path: [] },
	{ kind: 'closeLoop', path: routePath([{ latitude: -33.8688, longitude: 151.2093 }]) },
	{ kind: 'outAndBack' }
];

function link(steps: readonly RouteStep[], cuts: Cuts = NO_CUTS, pointCount = 11): EditLink {
	return { pointCount, steps, cuts };
}

function written(edit: EditLink): string {
	const fragment = editFragment(edit);
	if (fragment === null) throw new Error('The edit should fit a link.');
	return fragment;
}

describe('an edit’s link', () => {
	it('is no fragment for an edit that changes nothing, and no fragment is no edit', () => {
		expect(editFragment(link([]))).toBe('');
		expect(readEditFragment('', 11)).toEqual({ ok: true, steps: [], cuts: null });
		expect(readEditFragment('#', 11)).toEqual({ ok: true, steps: [], cuts: null });
	});

	it('gives back every kind of step, and the cuts, as they were', () => {
		const cuts: Cuts = { stretch: { from: 1.234, to: 5678.9 }, pauses: 1 };

		const fragment = written(link(EVERY_STEP, cuts));

		expect(readEditFragment(fragment, 11)).toEqual({ ok: true, steps: EVERY_STEP, cuts });
		expect(readEditFragment(`#${fragment}`, 11)).toEqual({ ok: true, steps: EVERY_STEP, cuts });
		expect(fragment).toMatch(/^[A-Za-z0-9_.~-]+$/);
	});

	it('writes the format it documents: the line’s points, and the end as -1', () => {
		// 11 is "W"; the cuts 0, -1 and 1 differ by 0, -1 and 2, which zig-zag to 0, 1 and 4: "A", "B", "E".
		const cuts: Cuts = { stretch: { from: 0, to: Infinity }, pauses: 1 };

		expect(editFragment(link([], cuts))).toBe('1.W.ABE');
		expect(readEditFragment('1.W.ABE', 11)).toEqual({ ok: true, steps: [], cuts });
	});

	it('writes cuts alone, and reads them back with the pauses they take off', () => {
		const cuts: Cuts = { stretch: { from: 0, to: 250.5 }, pauses: 3 };

		expect(readEditFragment(written(link([], cuts)), 11)).toEqual({ ok: true, steps: [], cuts });
		expect(editFragment(link([], { ...NO_CUTS, pauses: 1 }))).not.toBe('');
	});

	it('replays an edit exactly on the line it was made on', () => {
		let session = some(openedSession(LINE));
		session = movingCut(session, 'end', STEP * 9.37);
		session = made(makingStep(session, { kind: 'reverse' }));
		session = some(beginningStretch(session));
		session = made(
			makingStep(session, {
				kind: 'replace',
				stretch: stepStretch(session, { from: STEP * 2.123456, to: STEP * 5.5 }),
				path: routePath(DETOUR)
			})
		);
		session = movingCut(session, 'start', STEP * 0.75);

		const read = readEditFragment(
			written({ pointCount: LINE.length, steps: session.steps, cuts: currentCuts(session) }),
			LINE.length
		);
		const replayed = read.ok ? openedSession(LINE, read.steps, read.cuts ?? undefined) : null;

		expect(replayed?.line.route).toEqual(session.line.route);
		expect(replayed?.steps).toEqual(session.steps);
		expect(replayed?.startMeters).toBeCloseTo(session.startMeters, 3);
		expect(replayed?.endMeters).toBe(session.endMeters);
	});

	it('costs a few characters a step, and about five a point of a path', () => {
		const straightened = written(
			link([{ kind: 'replace', stretch: { from: 1234.567, to: 2345.678 }, path: [] }], {
				stretch: { from: 0, to: 3456.789 },
				pauses: 0
			})
		);
		const trail = routePath(
			Array.from({ length: 200 }, (_, index) => ({
				latitude: 47.6 + index * 0.0001,
				longitude: 12.98 + Math.sin(index) * 0.0001
			}))
		);
		const followed = written(
			link([{ kind: 'replace', stretch: { from: 100, to: 900 }, path: trail }])
		);

		expect(straightened.length).toBeLessThanOrEqual(30);
		expect(followed.length).toBeLessThan(200 * 6 + 40);
	});

	const path = routePath(
		Array.from({ length: 3001 }, (_, index) => ({ latitude: 1, longitude: index * 0.00001 }))
	);

	it.each<[string, () => string, EditLinkProblem]>([
		['an edit of another line', () => written(link(EVERY_STEP, NO_CUTS, 12)), 'otherLine'],
		['a later format', () => '2.L.AAA', 'unsupportedVersion'],
		[
			'more steps than an edit keeps',
			() => written(link(Array.from({ length: 101 }, (): RouteStep => ({ kind: 'reverse' })))),
			'tooLarge'
		],
		[
			'more path than an edit keeps',
			() =>
				written(
					link([
						{ kind: 'closeLoop', path },
						{ kind: 'closeLoop', path }
					])
				),
			'tooLarge'
		],
		['a fragment longer than any edit', () => `1.${'A'.repeat(100_000)}`, 'tooLarge']
	])('refuses %s', (_, fragment, problem) => {
		expect(readEditFragment(fragment(), 11)).toEqual({ ok: false, problem });
	});

	it('is no edit, and says so, for anything else a stranger may have written', () => {
		const line = written(link([{ kind: 'reverse' }]))
			.split('.')
			.slice(0, 3)
			.join('.');
		const malformed = [
			'%E0%A4%A',
			'1',
			'1.',
			'1.!',
			`${line.split('.').slice(0, 2).join('.')}.`,
			`${line.split('.').slice(0, 2).join('.')}.!!!`,
			`${line}.`,
			`${line}.x`,
			`${line}.vA`,
			`${line}.v~`,
			`${line}.oA`,
			`${line}.cA~`,
			`${line}.c~!`,
			`${line}.c~~`,
			`${line}.r~`,
			`${line}.rAA`,
			`${line}.p`,
			`${line}.sA`,
			`${line}.tAAI`
		];

		for (const text of malformed) {
			expect(readEditFragment(text, 11), text).toEqual({ ok: false, problem: 'malformed' });
		}
	});

	it('is no edit for numbers that are no distance, no stretch or no pause', () => {
		const head = (cuts: readonly number[]) => `${stream([11])}.${stream(cuts)}`;

		expect(readEditFragment(`1.${head([-5, -1, 0])}`, 11)).toEqual({
			ok: false,
			problem: 'malformed'
		});
		expect(readEditFragment(`1.${head([500, 400, 0])}`, 11)).toEqual({
			ok: false,
			problem: 'malformed'
		});
		expect(readEditFragment(`1.${head([0, -1, 4])}`, 11)).toEqual({
			ok: false,
			problem: 'malformed'
		});
		expect(readEditFragment(`1.${head([0, -1, 0])}.s${stream([0])}`, 11)).toEqual({
			ok: false,
			problem: 'malformed'
		});
		const offTheGlobe = written(
			link([{ kind: 'closeLoop', path: [{ latitude: 91, longitude: 0 }] }])
		);
		expect(readEditFragment(offTheGlobe, 11)).toEqual({ ok: false, problem: 'malformed' });
	});

	it('never throws, whatever it is handed', () => {
		const alphabet = 'AZaz09-_.~%#!cposrtv';
		let seed = 7;
		for (let trial = 0; trial < 2000; trial++) {
			let text = '1.';
			const length = trial % 40;
			for (let index = 0; index < length; index++) {
				seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
				text += alphabet.charAt(seed % alphabet.length);
			}
			expect(() => readEditFragment(text, 11)).not.toThrow();
		}
	});

	it('keeps no edit of a line too long for its distances to fit a link', () => {
		expect(editFragment(link([{ kind: 'startAt', meters: 20_000_000 }]))).toBeNull();
		expect(
			editFragment(link([], { stretch: { from: 18_000_000, to: Infinity }, pauses: 0 }))
		).toBeNull();
	});
});

/** Whole numbers as a link writes them: one polyline stream, in base64url digits. */
function stream(values: readonly number[]): string {
	return toLinkDigits(encodeIntegers(values));
}
