// An isolated schedule and a read-only rehearsal. Neither is wired to
// Wrangler. Report only public record names, never CloudKit errors or URLs.
import { known, previous, publish, remove, renew, reserve, rows } from './catalog.ts';
import { check } from './checks.ts';
import { available, materialize, prefix, sweep, type Services } from './files.ts';
import { discover, fingerprint, publication, type Kind } from './publications.ts';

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
		await reserve(env.db, started, next);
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
				'DELETE FROM mirror_stage WHERE generation=? AND started=?',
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

async function scan(pass: Pass, kind: Kind, parents = new Set<string>()) {
	const { env } = pass;
	const ids = new Set<string>();
	let complete = true;
	try {
		for await (const id of discover(env.source, kind)) ids.add(id);
	} catch {
		complete = false;
	}
	for (const row of await known(env.db, kind)) ids.add(row.id);
	const report = {
		complete,
		copy: [] as string[],
		renew: [] as string[],
		remove: [] as string[],
		failed: [] as string[]
	};
	for (const id of ids) {
		try {
			check(env.now() < pass.started + 300);
			const action = await reconcile(pass, kind, id, parents);
			report[action].push(id);
		} catch {
			report.failed.push(id);
		}
	}
	return report;
}

async function compare(pass: Pass) {
	const hikes = await scan(pass, 'hikes');
	return {
		hikes,
		contributions: await scan(pass, 'contributions', new Set([...hikes.copy, ...hikes.renew]))
	};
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
 AND ? BETWEEN unixepoch()-299 AND unixepoch() RETURNING id`,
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
