import { describe, it, expect } from 'vitest';
import { admitted, Retry } from './wikimedia-budget.ts';
import { quota } from './wikimedia.fixtures.ts';

describe('the shared Wikimedia budget', () => {
	it('permits only three concurrent calls and fences a late release after reclamation', async () => {
		const { db, database } = quota();
		let time = 1;
		const hold = Promise.withResolvers<undefined>();
		const next = Promise.withResolvers<undefined>();
		const acquire = (turn: Promise<void>) =>
			admitted(
				database,
				() => time,
				() => turn
			);
		const calls = Array.from({ length: 3 }, () => acquire(hold.promise));
		await expect(acquire(Promise.resolve())).rejects.toBeInstanceOf(Retry);
		time += 30000;
		const active = Array.from({ length: 3 }, () => acquire(next.promise));
		hold.resolve(undefined);
		await Promise.all(calls);
		await expect(acquire(Promise.resolve())).rejects.toBeInstanceOf(Retry);
		next.resolve(undefined);
		await Promise.all(active);
		await acquire(Promise.resolve());
		expect(db.prepare('SELECT sum(calls) AS n FROM wikimedia_calls').get()).toMatchObject({ n: 7 });
	});

	it('counts failures and both sides of a minute boundary, with slack for a delayed reservation', async () => {
		const { database } = quota();
		let now = 64999;
		const call = () =>
			admitted(
				database,
				() => now,
				() => Promise.resolve()
			);
		await expect(
			admitted(
				database,
				() => now,
				() => Promise.reject(new Error('offline'))
			)
		).rejects.toThrow('offline');
		for (let i = 0; i < 179; i++) await call();
		now += 65000;
		await expect(call()).rejects.toBeInstanceOf(Retry);
		now += 1;
		await expect(call()).resolves.toBeUndefined();
		now = 100;
		await expect(call()).rejects.toBeInstanceOf(Retry);
	});

	it('never sends on a delayed or backward reservation', async () => {
		const { database, db } = quota();
		for (const delta of [5000, -1]) {
			let now = 16000;
			await expect(
				admitted(
					database,
					() => {
						now += delta;
						return now;
					},
					() => Promise.resolve()
				)
			).rejects.toThrow('Late reservation');
		}
		expect(db.prepare('SELECT sum(leased_until) AS n FROM wikimedia_calls').get()).toMatchObject({
			n: 0
		});
	});
});
