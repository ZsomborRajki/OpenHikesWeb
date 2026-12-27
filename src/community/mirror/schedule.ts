// An isolated schedule and a read-only rehearsal. Neither is wired to
// Wrangler. Report only public record names, never CloudKit errors or URLs.
import {
	known,
	orphans,
	resume,
	save,
	type Progress,
	type Candidate,
	previous,
	publish,
	remove,
	renew,
	reserve,
	rows
} from './catalog.ts';
import { check } from './checks.ts';
import { drainQueue, available, materialize, prefix, sweep, type Services } from './files.ts';
import { screening, discover, fingerprint, publication, type Kind } from './publications.ts';

interface Pass {
	env: Services;
	started: number;
	dry: boolean;
}

async function stage({ env, started, dry }: Pass, same: boolean) {
	let generation = null;
	if (!dry && !same) {
		const next = env.generation();
		check(!(await env.files.list(prefix(next))).length);
		await reserve(env.db, started, next, env.ownerNonce());
		generation = next;
	}
	return generation;
}

async function reconcile(pass: Pass, kind: Kind, id: string, parents: Set<string>) {
	const { env, started, dry } = pass;
	const old = await previous(env.db, kind, id);
	const item = await publication(env.source, kind, id);
	if (!item) {
		if (!dry) await remove(env.db, started, kind, id, old);
		return 'remove';
	}
	checkParent(item.details, parents);
	const signature = await env.digest(fingerprint(item));
	const same = old?.fingerprint === signature ? await available(env, item, old.generation) : false;
	const generation = await stage(pass, same);
	try {
		const files = same ? null : await materialize(env, item, started, generation);
		const fresh = await publication(env.source, kind, id);
		if (!fresh) {
			if (!dry) await remove(env.db, started, kind, id, old);
			return 'remove';
		}
		check((await env.digest(fingerprint(fresh))) === signature);
		check(env.now() < started + 300);
		if (same) {
			check(old !== undefined);
			if (!dry) await renew(env.db, started, item, old);
			return 'renew';
		}
		if (generation) {
			check(files !== null);
			await publish(env.db, started, item, { ...files, generation, fingerprint: signature }, old);
		}
		return 'copy';
	} finally {
		// A commit consumes its reservation, including if its reply was lost.
		if (generation)
			await rows(
				env.db,
				'DELETE FROM mirror_stage WHERE generation=? AND started=? AND in_flight=0',
				generation,
				started
			);
	}
}

function checkParent(
	details: { kind: 'hikes' } | { kind: 'contributions'; hike: string | null },
	parents: Set<string>
) {
	if (details.kind === 'contributions' && details.hike !== null) check(parents.has(details.hike));
}

function lane(kind: Kind) {
	return {
		kind,
		seen: new Set<string>(),
		candidates: [] as Candidate[],
		report: {
			complete: true,
			copy: [] as string[],
			renew: [] as string[],
			remove: [] as string[],
			failed: [] as string[]
		}
	};
}

type Lane = ReturnType<typeof lane>;
interface Work extends Pass {
	entered: number;
	parents: Set<string>;
}

// Bound a slow item too. Do not start another upstream request once
// the next phase is due. Each request also needs a transport timeout.
function within(work: Work, deadline: number): Pass {
	const source = work.env.source;
	const live = () => {
		check(before(work, deadline));
		return source;
	};
	return {
		...work,
		env: {
			...work.env,
			source: {
				post: (path, body) => live().post(path, body),
				verifiedBytes: (file, limit) => live().verifiedBytes(file, limit),
				probe: (file) => live().probe(file),
				authorID: (creator) => source.authorID(creator)
			}
		}
	};
}

async function visit(work: Work, target: Lane, id: string, deadline: number) {
	if (target.seen.has(id)) return;
	target.seen.add(id);
	try {
		const action = await reconcile(within(work, deadline), target.kind, id, work.parents);
		target.report[action].push(id);
		if (target.kind === 'hikes' && action !== 'remove') work.parents.add(id);
	} catch {
		target.report.failed.push(id);
	}
}

// Each phase can use time left by earlier ones. Never spend the whole
// pass discovering new hikes while older leases or other sets wait.
function before(work: Work, seconds: number) {
	const remaining = work.started + 300 - work.entered;
	return work.env.now() < work.entered + remaining * (work.dry ? 1 : seconds / 300);
}

async function refresh(work: Work, target: Lane, deadline: number) {
	for (const { id } of target.candidates) {
		if (!before(work, deadline)) {
			target.report.complete = false;
			break;
		}
		await visit(work, target, id, deadline);
	}
}

async function screenBatch(work: Work, target: Lane, batch: Candidate[]) {
	const { env, dry, started } = work;
	const { kind, seen, report } = target;
	const outcomes = await screening(
		env.source,
		kind,
		batch.map((row) => row.id)
	).catch(() => null);
	for (const { id, old } of batch) {
		const result = outcomes?.get(id);
		if (result === 'present') continue;
		seen.add(id);
		try {
			check(result === 'missing');
			if (!dry) await remove(env.db, started, kind, id, old);
			report.remove.push(id);
		} catch {
			report.failed.push(id);
		}
	}
}

// Only exact public IDs go into the cheap first pass. Opening any
// submission waits until both types have had a chance to take down.
async function screen(work: Work, target: Lane, state: Progress, deadline: number) {
	const { db } = work.env;
	const missing = target.kind === 'hikes' ? await orphans(db) : [];
	const existing = await known(db, target.kind);
	const items = [...missing, ...existing];
	target.candidates = [...existing, ...missing];
	const from = items.length ? state.lookup_offset % items.length : 0;
	const ordered = items.slice(from).concat(items.slice(0, from));
	state.lookup_offset = 0;
	for (let index = 0; index < ordered.length; index += 200) {
		if (!before(work, deadline)) {
			state.lookup_offset = (from + index) % items.length;
			target.report.complete = false;
			break;
		}
		await screenBatch(work, target, ordered.slice(index, index + 200));
	}
}

async function scan(work: Work, target: Lane, state: Progress, deadline: number) {
	const { env, started, dry } = work;
	const markers = new Set<string>();
	const pageLimit = dry ? Infinity : 20;
	const resumed = state.marker !== null || state.skipped !== 0;
	let finished = false;
	try {
		while (before(work, deadline) && markers.size < pageLimit) {
			const { ids, next } = await discover(env.source, target.kind, state.marker);
			if (next !== null) {
				check(!markers.has(next));
				markers.add(next);
			}
			for (const id of ids.slice(state.skipped)) {
				if (!before(work, deadline)) return;
				await visit(work, target, id, deadline);
				state.skipped++;
			}
			state.skipped = 0;
			state.marker = next;
			if (next === null) {
				finished = true;
				return;
			}
		}
	} catch {
		// Expired or cyclic cursors restart at the newest page next pass.
		state.marker = null;
		state.skipped = 0;
	} finally {
		target.report.complete = [target.report.complete, finished, !resumed].every(Boolean);
		if (!dry) await save(env.db, target.kind, started, state);
	}
}

async function compare(pass: Pass) {
	const work = { ...pass, entered: pass.env.now(), parents: new Set<string>() };
	const hikes = lane('hikes');
	const contributions = lane('contributions');
	const position = (kind: Kind) =>
		pass.dry ? { marker: null, skipped: 0, lookup_offset: 0 } : resume(pass.env.db, kind);
	const state = await position('hikes');
	const sets = await position('contributions');
	await screen(work, hikes, state, 30);
	await screen(work, contributions, sets, 60);
	if (!pass.dry && (hikes.report.remove.length || contributions.report.remove.length))
		await drainQueue(pass.env);
	await refresh(work, hikes, 120);
	await refresh(work, contributions, 200);
	await scan(work, hikes, state, 250);
	await scan(work, contributions, sets, 300);
	return { hikes: hikes.report, contributions: contributions.report };
}

export function dryRun(env: Services) {
	return compare({ env, started: env.now(), dry: true });
}

export async function scheduled(env: Services) {
	// A delayed invocation must not fence out the next punctual tick.
	const started = Math.floor(env.now() / 300) * 300;
	const won = await rows(
		env.db,
		`UPDATE mirror_clock SET started=? WHERE id=1 AND started+300<=?
 AND ? BETWEEN unixepoch()-299 AND unixepoch()+5 RETURNING id`,
		started,
		started,
		started
	);
	if (!won.length) return null;
	try {
		return await compare({ env, started, dry: false });
	} finally {
		check((await sweep(env)) === 0);
	}
}
