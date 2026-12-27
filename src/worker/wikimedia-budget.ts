import { numberAt, objectAt } from '#lib/hikes/document-fields.ts';

export interface WikimediaBudget {
	prepare(sql: string): { bind(...values: number[]): { first(): Promise<unknown> } };
}

export class Retry extends Error {
	readonly seconds: number;
	readonly status: number;

	constructor(seconds: number, status = 503) {
		super('Wikimedia unavailable');
		this.seconds = seconds;
		this.status = status;
	}
}

// One conditional UPDATE on the D1 primary. Charge every attempt before
// sending it. Each slot can fund at most 60 attempts in any two adjacent
// 65-second buckets, covering a rolling minute plus reservation latency.
// A lost release recovers after 30 s, well past the app's 15 s timeout.
// A generation fences out late releases, even when the clock hasn't moved.
const reserve = `
 UPDATE wikimedia_calls
 SET generation=generation+1, leased_until=?1+30000,
     previous=CASE WHEN period=?2 THEN previous WHEN period=?2-1 THEN calls ELSE 0 END,
     calls=CASE WHEN period=?2 THEN calls+1 ELSE 1 END, period=?2
 WHERE slot=(
   SELECT slot FROM wikimedia_calls
   WHERE leased_until<=?1
     AND (SELECT max(pause_until) FROM wikimedia_calls)<=?1
     AND (SELECT max(period) FROM wikimedia_calls)<=?2
     AND CASE WHEN period=?2 THEN calls+previous WHEN period=?2-1 THEN calls ELSE 0 END < 60
   ORDER BY generation LIMIT 1
 )
 RETURNING slot,generation`;

// A late release still carries a provider embargo, even after losing its slot.
const release = `
 UPDATE wikimedia_calls SET leased_until=CASE WHEN generation=?2 THEN 0 ELSE leased_until END,
 pause_until=max(pause_until,?3)
 WHERE slot=?1 RETURNING slot`;

export async function admitted<T>(db: WikimediaBudget, now: () => number, ask: () => Promise<T>) {
	const started = now();
	const row = await db
		.prepare(reserve)
		.bind(started, Math.floor(started / 65000))
		.first();
	if (!row) {
		const state = await db
			.prepare('SELECT max(pause_until) AS deadline FROM wikimedia_calls')
			.bind()
			.first();
		const deadline = numberAt(objectAt(state, 'gate'), 'deadline', 'gate', 0);
		throw new Retry(Math.max(2, Math.ceil((deadline - now()) / 1000)), 429);
	}
	const fields = objectAt(row, 'gate');
	const slot = numberAt(fields, 'slot', 'gate', 1);
	const generation = numberAt(fields, 'generation', 'gate', 1);
	let pause = 0;
	try {
		const elapsed = now() - started;
		if (elapsed < 0 || elapsed >= 5000) throw new Error('Late reservation');
		return await ask();
	} catch (error) {
		if (error instanceof Retry) pause = now() + error.seconds * 1000;
		throw error;
	} finally {
		await db.prepare(release).bind(slot, generation, pause).first();
	}
}
