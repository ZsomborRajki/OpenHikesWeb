import { beforeDeadline } from '../deadline.ts';
import { check } from './checks.ts';
import { read, type Source, type Publication } from './publications.ts';
import { publicRoute } from './route.ts';
import { rows, type Catalog } from './catalog.ts';

export interface Files {
	create(key: string, data: Uint8Array, owner: string): Promise<boolean>;
	// Compare metadata and delete atomically. An absent key is success.
	// False means another owner or missing metadata, never a transport error.
	eraseOwned(key: string, owner: string): Promise<boolean>;
	// One ordered page (at least 110 keys so available() sees a full generation).
	// Skip keys through the optional exclusive lower bound.
	list(prefix: string, after?: string): Promise<string[]>;
	erase(keys: string[]): Promise<void>;
	purge(generation: string): Promise<void>;
}

export interface Images {
	// Decode under a 1600 px longest-side cap (CommunityPublisher).
	// Re-encode without metadata. Any unsupported input fails the item.
	jpeg(input: Uint8Array, width: 320 | 1280 | 1600): Promise<Uint8Array>;
}

export interface Services {
	db: Catalog;
	source: Source;
	files: Files;
	images: Images;
	now(): number;
	generation(): string;
	ownerNonce(): string;
	digest(bytes: Uint8Array): Promise<string>;
}

export function prefix(generation: string) {
	check(/^[0-9a-f]{32}$/.test(generation));
	return generation + '/';
}

export function checkedKey(generation: string, key: string) {
	const root = prefix(generation);
	check(key.startsWith(root) && /^[a-z0-9_-]+(?:\.[a-z0-9]+)?$/.test(key.slice(root.length)));
	return key;
}

// Set the fence before dispatch. A rejected create may still land after
// its caller sees a timeout. Only a definitive reply releases the fence.
async function writing(db: Catalog, generation: string, pending: number) {
	const [stage] = await rows<{ nonce: string }>(
		db,
		'UPDATE mirror_stage SET in_flight=? WHERE generation=? AND conflict=0 AND started+300>unixepoch() RETURNING nonce',
		pending,
		generation
	);
	return stage?.nonce;
}

export async function create(
	env: Pick<Services, 'db' | 'now' | 'files' | 'digest'>,
	generation: string,
	slot: string,
	bytes: Uint8Array,
	started: number
) {
	const key = checkedKey(generation, prefix(generation) + slot);
	check(bytes.length > 0 && bytes.length <= 16 * 1024 * 1024);
	const digest = await env.digest(bytes);
	const owner = await writing(env.db, generation, 1);
	check(owner !== undefined);
	// The database reply may have been in transit beyond the pass.
	// Keep the entire possible write inside the drainer’s grace period.
	check(env.now() < started + 300);
	if (!(await env.files.create(key, bytes, owner))) {
		await rows(
			env.db,
			'UPDATE mirror_stage SET conflict=1,in_flight=0 WHERE generation=?',
			generation
		);
		throw new Error('Generation conflict');
	}
	if ((await writing(env.db, generation, 0)) !== owner) {
		// A write that returned after its reservation was swept cannot commit.
		check(await env.files.eraseOwned(key, owner));
		throw new Error('Late write');
	}
	return { key, digest };
}

export async function materialize(
	env: Services,
	item: Publication,
	started: number,
	generation: string | null
) {
	const d = item.details;
	let route = null;
	let distance = 0;
	if (d.kind === 'hikes') {
		const bytes = await read(env.source, d.route);
		const converted = publicRoute(
			bytes,
			{
				title: d.title,
				date: d.date ?? '0001-01-01',
				sharedBy: item.credit || null,
				notes: d.notes
			},
			started
		);
		distance = converted.distance;
		if (generation)
			route = (await create(env, generation, 'route.json', converted.data, started)).key;
	}
	const photos = [];
	for (const [index, photo] of item.photos.entries()) {
		const bytes = await read(env.source, photo);
		const render = async (width: 320 | 1280 | 1600) => {
			const data = await env.images.jpeg(bytes, width);
			check(data[0] === 255 && data[1] === 216 && data.at(-2) === 255 && data.at(-1) === 217);
			return generation
				? create(env, generation, `${String(index)}-${String(width)}.jpg`, data, started)
				: null;
		};
		photos.push({
			coordinate: item.coordinates[index],
			original: await render(1600),
			small: await render(320),
			large: await render(1280)
		});
	}
	return { photos: JSON.stringify(photos), route, distance };
}

export async function available(env: Services, item: Publication, generation: string) {
	const assets = item.details.kind === 'hikes' ? [item.details.route, ...item.photos] : item.photos;
	for (const asset of assets) {
		const proof = await env.source.probe(asset);
		check(proof.size === asset.size && proof.fileChecksum === asset.fileChecksum);
	}
	const keys = new Set(await env.files.list(prefix(generation)));
	if (item.details.kind === 'hikes' && !keys.has(prefix(generation) + 'route.json')) return false;
	return item.photos.every((_, index) =>
		[320, 1280, 1600].every((width) =>
			keys.has(prefix(generation) + String(index) + '-' + String(width) + '.jpg')
		)
	);
}

interface Job {
	id: number;
	generation: string;
	nonce: string | null;
	publication_id: string;
}

type Store = Pick<Services, 'db' | 'files'>;

// Persist each conflict at the point of observation. Neither a stalled
// sibling nor a missing purge reply can delay the quarantine.
async function eraseKey({ files, db }: Store, generation: string, key: string, nonce: string) {
	try {
		if (await files.eraseOwned(key, nonce)) return true;
	} catch {
		// An unavailable key must not strand unrelated files in this prefix.
		return false;
	}
	await rows(
		db,
		'UPDATE mirror_owners SET quarantined=1 WHERE generation=? AND nonce=?',
		generation,
		nonce
	);
	throw new Error('Generation conflict');
}

interface Claim extends Job {
	busy_until: number;
	purged: number;
	last_key: string | null;
}

// Record progress before dispatch, including when a worker dies mid-pair.
// A stale claim cannot move the next worker's starting point.
async function checkpoint(db: Catalog, claim: Claim, key: string) {
	const result = await rows(
		db,
		`UPDATE removals SET last_key=?
 WHERE id=? AND generation=? AND busy_until=? AND busy_until>unixepoch()
 AND NOT EXISTS (SELECT 1 FROM mirror_owners WHERE generation=? AND quarantined=1)
 RETURNING id`,
		key,
		claim.id,
		claim.generation,
		claim.busy_until,
		claim.generation
	);
	check(result.length === 1);
}

async function erasePage(store: Store, job: Claim, keys: string[], deadline: AbortSignal) {
	const { nonce, generation } = job;
	if (nonce === null) {
		await store.files.erase(keys);
		return true;
	}
	let complete = true;
	for (let i = 0; i < keys.length; i += 2) {
		deadline.throwIfAborted();
		const pair = keys.slice(i, i + 2);
		const last = pair.at(-1);
		check(last !== undefined);
		await checkpoint(store.db, job, last);
		deadline.throwIfAborted();
		const results = await Promise.allSettled(
			pair.map((key) => eraseKey(store, generation, key, nonce))
		);
		for (const result of results) {
			check(result.status === 'fulfilled');
			if (!result.value) complete = false;
		}
	}
	return complete;
}

async function drain(store: Store, job: Claim, deadline: AbortSignal) {
	const { generation, nonce, publication_id, last_key } = job;
	// Only confirmed, non-mirror publications use the legacy bulk delete.
	check(nonce !== null || publication_id !== '');
	const root = prefix(generation);
	let after = last_key === null ? undefined : checkedKey(generation, last_key);
	let failed = false;
	// At most 109 single-key pages plus the end of the suffix and the
	// final unfiltered check. A cursor can never certify an empty prefix.
	for (let batch = 0; batch <= 110; batch++) {
		deadline.throwIfAborted();
		const keys = await store.files.list(root, after);
		if (!keys.length) {
			check(!failed);
			if (after === undefined) return;
			after = undefined;
			continue;
		}
		deadline.throwIfAborted();
		const safe = keys.map((key) => checkedKey(generation, key));
		if (!(await erasePage(store, job, safe, deadline))) failed = true;
		if (failed || after !== undefined) after = safe.at(-1);
	}
	throw new Error('Incomplete removal');
}

// Independently scheduled each minute even if the upstream pass stalls.
export async function sweep({ db, files }: Pick<Services, 'db' | 'files'>) {
	for (const table of ['hikes', 'contributions'])
		await rows(db, `DELETE FROM ${table} WHERE verified_until<=unixepoch()`);
	// Allow writes in flight a minute beyond the last valid pass.
	await rows(db, 'DELETE FROM mirror_stage WHERE started+360<=unixepoch()');
	return drainQueue({ db, files });
}

async function purge({ files, db }: Store, job: Job) {
	await files.purge(job.generation);
	// A purge confirmation is durable even if the origin stalls or the
	// caller loses its slot. Never transfer it to a different generation.
	await rows(
		db,
		'UPDATE removals SET purged=1 WHERE id=? AND generation=?',
		job.id,
		job.generation
	);
}

async function clearGeneration(store: Store, job: Claim, deadline: AbortSignal) {
	const { db } = store;
	prefix(job.generation);
	const results = await Promise.allSettled([
		job.purged === 1 ? undefined : purge(store, job),
		drain(store, job, deadline)
	]);
	check(results.every((r) => r.status === 'fulfilled'));
	// Even a late confirmation is valid until a successor claims the row.
	// Its quarantine may still be in transit when this purge completes.
	const removed = await rows(
		db,
		`DELETE FROM removals WHERE id=? AND generation=? AND purged=1 AND busy_until=?
 AND NOT EXISTS (SELECT 1 FROM mirror_owners WHERE generation=? AND quarantined=1)
 RETURNING id`,
		job.id,
		job.generation,
		job.busy_until,
		job.generation
	);
	return removed.length > 0 || retired(db, job);
}

async function retired(db: Catalog, job: Job) {
	return !(await rows(db, 'SELECT id FROM removals WHERE id=?', job.id)).length;
}

async function claim(store: Store, job: Job, deadline: AbortSignal) {
	const { db } = store;
	const [lease] = await rows<Pick<Claim, 'busy_until' | 'purged' | 'last_key'>>(
		db,
		`UPDATE removals SET busy_until=unixepoch()+11
 WHERE id=? AND generation=? AND busy_until<=unixepoch()
 AND NOT EXISTS (SELECT 1 FROM mirror_owners WHERE generation=? AND quarantined=1)
 RETURNING busy_until,purged,last_key`,
		job.id,
		job.generation,
		job.generation
	);
	if (!lease) {
		// A stale snapshot may include a completed job. A busy one still
		// needs confirmation, so the caller must not report it as cleared.
		return retired(db, job);
	}
	try {
		deadline.throwIfAborted();
		return await clearGeneration(store, { ...job, ...lease }, deadline);
	} catch (error) {
		// Release a failed operation promptly without unlocking a newer retry.
		await rows(
			db,
			'UPDATE removals SET busy_until=0 WHERE id=? AND busy_until=?',
			job.id,
			lease.busy_until
		);
		throw error;
	}
}

async function attempt(task: Promise<boolean>, deadline: AbortSignal) {
	try {
		return await beforeDeadline(task, deadline);
	} catch {
		return false;
	}
}

// Give new takedowns and their children a turn even during a backlog.
// Work from both ends so old retries still advance under steady writes.
// A stuck generation yields its slot within the review's 30-second budget.
export async function drainQueue(store: Store, deadline = () => AbortSignal.timeout(10000)) {
	const { db } = store;
	const queue = await rows<Job>(
		db,
		`SELECT id,r.generation,publication_id,nonce FROM removals r
 LEFT JOIN mirror_owners USING(generation) WHERE coalesce(quarantined,0)=0
 ORDER BY busy_until=0,busy_until,id`
	);

	let oldest = 0;
	let newest = queue.length - 1;
	let failed = 0;
	// An expired timer frees a slot, but the operation may still be alive.
	// Allow one replacement wave before yielding to the next sweep.
	let outstanding = 0;
	async function work(retry: boolean) {
		while (oldest <= newest && outstanding < 12) {
			const job = queue[retry ? oldest++ : newest--];
			if (!job) continue;
			const signal = deadline();
			outstanding++;
			const task = claim(store, job, signal).finally(() => {
				outstanding--;
			});
			if (!(await attempt(task, signal))) failed++;
		}
	}
	await Promise.all(Array.from({ length: 6 }, (_, index) => work(index % 2 === 0)));
	return failed + (newest - oldest + 1);
}
