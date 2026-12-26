import { check } from './checks.ts';
import { read, type Source, type Publication } from './publications.ts';
import { publicRoute } from './route.ts';
import { rows, type Catalog } from './catalog.ts';

export interface Files {
	create(key: string, data: Uint8Array, owner: string): Promise<boolean>;
	// Compare metadata and delete atomically. An absent key is success.
	// False means another owner or missing metadata, never a transport error.
	eraseOwned(key: string, owner: string): Promise<boolean>;
	// At most one page (at least 110 keys so available() sees a full generation).
	// Drain repeats until the prefix is empty.
	list(prefix: string): Promise<string[]>;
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

async function create(
	env: Services,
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

class ForeignObject extends Error {}

async function drain(files: Files, { generation, nonce, publication_id }: Job) {
	// Only confirmed, non-mirror publications use the legacy bulk delete.
	check(nonce !== null || publication_id !== '');
	const root = prefix(generation);

	// A page may be shorter than requested. A failed drain keeps the row.
	for (let batch = 0; batch <= 110; batch++) {
		const keys = await files.list(root);
		if (!keys.length) return;
		const safe = keys.map((key) => checkedKey(generation, key));
		if (nonce === null) await files.erase(safe);
		else
			for (const key of safe) if (!(await files.eraseOwned(key, nonce))) throw new ForeignObject();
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

export async function drainQueue({ db, files }: Pick<Services, 'db' | 'files'>) {
	let failed = 0;
	const queue = await rows<Job>(
		db,
		`SELECT id,r.generation,publication_id,nonce FROM removals r
 LEFT JOIN mirror_owners USING(generation) WHERE coalesce(quarantined,0)=0 ORDER BY id`
	);
	for (const job of queue) {
		try {
			prefix(job.generation);
			const results = await Promise.allSettled([files.purge(job.generation), drain(files, job)]);
			const deletion = results[1];
			if (deletion.status === 'rejected' && deletion.reason instanceof ForeignObject) {
				await rows(
					db,
					'UPDATE mirror_owners SET quarantined=1 WHERE generation=? AND nonce=?',
					job.generation,
					job.nonce
				);
			}
			check(results.every((r) => r.status === 'fulfilled'));
			await rows(db, 'DELETE FROM removals WHERE id=? AND generation=?', job.id, job.generation);
		} catch {
			failed++;
		}
	}
	return failed;
}
