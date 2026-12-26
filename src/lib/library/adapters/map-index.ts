import { mapPlan } from '../map-plan.ts';
import type { Records } from '../records.ts';
export const MAP_LIMIT = 64 * 1024 * 1024;
export const TOTAL_LIMIT = MAP_LIMIT * 3;
const key = 'offline-maps-v1';

export interface Pack {
	owner: string;
	stamp: string;
	manifest: string;
	files: Map<string, number>;
}
export const resource = (path: string) => ['offline', path];

export function readIndex(tx: IDBTransaction) {
	return tx.objectStore('settings').get(key);
}
export function unpack(row: unknown): Pack[] {
	if (row === undefined) return [];
	if (!row || typeof row !== 'object' || !('maps' in row) || !Array.isArray(row.maps))
		throw new Error('unreadable');
	return row.maps as Pack[];
}
export function sizes(maps: Pack[]) {
	const result = new Map<string, number>();
	for (const map of maps) for (const [path, size] of map.files) result.set(path, size);
	return result;
}
export function total(files?: Map<string, number>) {
	return files ? [...files.values()].reduce((sum, length) => sum + length, 0) : 0;
}
export function write(tx: IDBTransaction, before: Pack[], after: Pack[]) {
	const store = tx.objectStore('settings');
	const remaining = sizes(after);
	if (after.length > 100 || total(remaining) > TOTAL_LIMIT) throw new Error('full');
	for (const path of sizes(before).keys()) if (!remaining.has(path)) store.delete(resource(path));
	store.put({ id: key, maps: after });
}

// The early sharing build could change a hike without releasing its map.
// There was no route fingerprint. Only retain an exact match to the plan
// for the current line under the pack's own manifest.
function matches(pack: Pack, line: Records['detail']['route']) {
	try {
		const paths = mapPlan(JSON.parse(pack.manifest), line);
		return paths.length === pack.files.size && paths.every((path) => pack.files.has(path));
	} catch {
		return false;
	}
}

export function mapMigration(tx: IDBTransaction) {
	// Queue before the summaries cursor so its first step sees this index.
	const request = readIndex(tx);
	let packs: Pack[] = [];
	request.onsuccess = () => {
		packs = unpack(request.result);
	};
	const live = new Set<Pack>();
	return {
		visit(detail: Records['detail']) {
			for (const pack of packs)
				if (pack.owner === detail.id && matches(pack, detail.route)) live.add(pack);
		},
		finish() {
			if (live.size !== packs.length)
				write(
					tx,
					packs,
					packs.filter((pack) => live.has(pack))
				);
		}
	};
}
