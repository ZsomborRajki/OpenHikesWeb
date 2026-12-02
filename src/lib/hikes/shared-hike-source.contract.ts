//
// What every `SharedHikeSource` does, whatever it reads from. Each adapter's
// own suite runs this against itself.
//

import { describe, expect, it } from 'vitest';
import { TRAIL_ID, TRAIL_TEXT, WALK_ID, WALK_TEXT } from './hike.fixtures.ts';
import type { SharedHikeSource } from './shared-hike-source.ts';

/** A source holding `documents`, by link id. */
export type SourceMaker = (documents: Readonly<Record<string, string>>) => SharedHikeSource;

export function describeSharedHikeSource(name: string, make: SourceMaker): void {
	describe(`${name}, as a shared-hike source`, () => {
		const source = (): SharedHikeSource =>
			make({ [WALK_ID]: WALK_TEXT, [TRAIL_ID]: TRAIL_TEXT, unreadableFixture00001: '{}' });

		it('gives the hike behind a link', async () => {
			const outcome = await source().load(WALK_ID);

			expect(outcome.ok && outcome.hike.title).toBe('Thumsee Loop');
		});

		it('tells two hikes apart', async () => {
			const outcome = await source().load(TRAIL_ID);

			expect(outcome.ok && outcome.hike.kind).toBe('trail');
		});

		it('finds nothing behind a link it does not hold', async () => {
			expect(await source().load('nobodySharedThis000000')).toEqual({
				ok: false,
				problem: 'notFound'
			});
		});

		it('finds nothing behind an address that is no link', async () => {
			expect(await source().load('../admin')).toEqual({ ok: false, problem: 'notFound' });
		});

		it('says so when it holds a document it cannot read', async () => {
			expect(await source().load('unreadableFixture00001')).toEqual({
				ok: false,
				problem: 'unreadable'
			});
		});
	});
}
