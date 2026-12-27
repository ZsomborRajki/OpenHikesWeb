import { check } from './checks.ts';
import type { Kind, Publication } from './publications.ts';

type Value = number | string | null;
interface Statement {
	bind(...values: Value[]): Statement;
	all(): Promise<{ results: unknown[] }>;
}
export interface Catalog {
	prepare(sql: string): Statement;
}
interface Previous {
	generation: string;
	publication_revision: string;
	submission_revision: string;
	fingerprint: string | null;
	submission_id: string;
}

export async function rows<T>(db: Catalog, sql: string, ...args: Value[]) {
	const statement = db.prepare(sql);
	return (await (args.length ? statement.bind(...args) : statement).all()).results as T[];
}

const active = 'EXISTS (SELECT 1 FROM mirror_clock WHERE started=? AND started+300>unixepoch())';
const matches =
	"id=? AND source='cloudkit' AND generation=? AND publication_revision=? AND submission_revision=?";
function compare(id: string, old: Previous) {
	return [id, old.generation, old.publication_revision, old.submission_revision];
}

async function changed(db: Catalog, id: string, sql: string, args: Value[]) {
	const result = await rows<{ id: string }>(db, sql + ' RETURNING id', ...args);
	check(result.length === 1 && result[0]?.id === id);
}

export interface Candidate {
	id: string;
	old?: Previous;
}

export async function known(db: Catalog, kind: Kind): Promise<Candidate[]> {
	const result = await rows<{ id: string } & Previous>(
		db,
		`SELECT id,generation,publication_revision,submission_revision,submission_id,fingerprint FROM ${kind} WHERE source='cloudkit' ORDER BY verified_until,id`
	);
	return result.map(({ id, ...old }) => ({ id, old }));
}

export function orphans(db: Catalog) {
	return rows<{ id: string }>(
		db,
		`SELECT DISTINCT hike_id AS id FROM contributions
 WHERE source='web' AND hike_id IS NOT NULL AND NOT EXISTS
 (SELECT 1 FROM hikes WHERE hikes.id=contributions.hike_id) ORDER BY hike_id`
	);
}

export interface Progress {
	marker: string | null;
	skipped: number;
	lookup_offset: number;
}

export async function resume(db: Catalog, kind: Kind) {
	const [state] = await rows<Progress>(
		db,
		'SELECT marker,skipped,lookup_offset FROM mirror_progress WHERE kind=?',
		kind
	);
	check(state !== undefined);
	return state;
}

export function save(db: Catalog, kind: Kind, started: number, state: Progress) {
	return rows(
		db,
		`UPDATE mirror_progress SET marker=?,skipped=?,lookup_offset=? WHERE kind=? AND EXISTS (SELECT 1 FROM mirror_clock WHERE started=?)`,
		state.marker,
		state.skipped,
		state.lookup_offset,
		kind,
		started
	);
}

export async function previous(db: Catalog, kind: Kind, id: string) {
	const [old] = await rows<Previous & { source: string }>(
		db,
		`SELECT source,generation,publication_revision,submission_revision,fingerprint,submission_id FROM ${kind} WHERE id=?`,
		id
	);
	check(!old || old.source === 'cloudkit');
	return old;
}

export async function remove(
	db: Catalog,
	started: number,
	kind: Kind,
	id: string,
	old: Previous | undefined
) {
	if (old)
		await changed(db, id, `DELETE FROM ${kind} WHERE ${matches} AND ${active}`, [
			...compare(id, old),
			started
		]);
	// If we stopped after the first delete, orphans() finds these children
	// again. A restored parent always wins this race.
	if (kind === 'hikes')
		await rows(
			db,
			`DELETE FROM contributions WHERE hike_id=? AND ${active}
 AND NOT EXISTS (SELECT 1 FROM hikes WHERE id=?)`,
			id,
			started,
			id
		);
}

export function renew(db: Catalog, started: number, item: Publication, old: Previous) {
	check(
		old.submission_id === item.submission &&
			old.publication_revision === item.publication &&
			old.submission_revision === item.revision
	);
	return changed(
		db,
		item.id,
		`UPDATE ${item.details.kind} SET verified_until=? WHERE ${matches} AND ${active}`,
		[started + 600, ...compare(item.id, old), started]
	);
}

export async function reserve(db: Catalog, started: number, generation: string, nonce: string) {
	const result = await rows<{ generation: string }>(
		db,
		`INSERT INTO mirror_stage(generation,started,nonce)
 SELECT ?,?,? WHERE ${active} AND NOT EXISTS (SELECT 1 FROM generations WHERE generation=?) RETURNING generation`,
		generation,
		started,
		nonce,
		started,
		generation
	);
	check(result[0]?.generation === generation);
}

interface Manifest {
	generation: string;
	photos: string;
	route: string | null;
	distance: number;
	fingerprint: string;
}

export function publish(
	db: Catalog,
	started: number,
	item: Publication,
	manifest: Manifest,
	old: Previous | undefined
) {
	const d = item.details;
	const record: Record<string, Value> = {
		source: 'cloudkit',
		submission_id: item.submission,
		author_id: item.author,
		author_name: item.credit,
		published_at: item.published,
		photos: manifest.photos,
		generation: manifest.generation,
		publication_revision: item.publication,
		submission_revision: item.revision,
		fingerprint: manifest.fingerprint,
		verified_until: started + 600,
		...(d.kind === 'hikes'
			? {
					title: d.title,
					latitude: d.latitude,
					longitude: d.longitude,
					hike_date: d.date,
					outline: d.outline,
					distance_meters: manifest.distance,
					route_key: manifest.route
				}
			: { taken_on: d.date, hike_id: d.hike, osm_relation: d.osm })
	};
	const keys = Object.keys(record);
	const values = Object.values(record);
	let guard = `${active} AND EXISTS (SELECT 1 FROM mirror_stage WHERE generation=? AND started=? AND web_id IS NULL AND conflict=0 AND in_flight=0)`;
	const args: Value[] = [started, manifest.generation, started];
	if (d.kind === 'contributions' && d.hike !== null) {
		guard +=
			" AND EXISTS (SELECT 1 FROM hikes WHERE id=? AND source='cloudkit' AND verified_until>unixepoch())";
		args.push(d.hike);
	}
	if (old)
		return changed(
			db,
			item.id,
			`UPDATE ${d.kind} SET ${keys.map((k) => k + '=?').join(',')}
 WHERE ${matches} AND ${guard}`,
			[...values, ...compare(item.id, old), ...args]
		);
	return changed(
		db,
		item.id,
		`INSERT INTO ${d.kind}(id,${keys.join(',')})
 SELECT ?,${keys.map(() => '?').join(',')} WHERE ${guard}`,
		[item.id, ...values, ...args]
	);
}
