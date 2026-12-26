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

	it('honors a delayed provider pause without clearing the new lease', async () => {
		const entered = Promise.withResolvers<undefined>();
		const release = Promise.withResolvers<undefined>();
		const hold = Promise.withResolvers<undefined>();
		const { db, database } = quota(() => {
			entered.resolve(undefined);
			return release.promise;
		});
		let time = 1;
		const now = () => time;
		const original = admitted(database, now, () => Promise.reject(new Retry(120)));
		await entered.promise;
		time += 31000;
		const active = Array.from({ length: 3 }, () => admitted(database, now, () => hold.promise));
		release.resolve(undefined);
		await expect(original).rejects.toMatchObject({ seconds: 120 });
		expect(
			db.prepare('SELECT count(*) AS occupied FROM wikimedia_calls WHERE leased_until > 0').get()
		).toMatchObject({ occupied: 3 });
		hold.resolve(undefined);
		await Promise.all(active);
		await expect(admitted(database, now, () => Promise.resolve())).rejects.toMatchObject({
			seconds: 89
		});
		time += 89000;
		await expect(admitted(database, now, () => Promise.resolve())).resolves.toBeUndefined();
	});
});
