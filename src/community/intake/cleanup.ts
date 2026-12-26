import { rows, type Catalog } from '../mirror/catalog.ts';
import { check } from '../mirror/checks.ts';
import type { WaitingFiles } from './parts.ts';

// Include a minute for bounded in-flight creates. Delete immediately, then
// repeat after the fence even when a timed-out create has not surfaced yet.
export async function sweepWaiting(db: Catalog, files: WaitingFiles) {
	await rows(
		db,
		`INSERT OR IGNORE INTO decisions
 SELECT id,'expire','system',unixepoch() FROM submissions
 WHERE created_at+86400<=unixepoch()
 AND NOT EXISTS (SELECT 1 FROM notices WHERE submission_id=id)
 AND NOT EXISTS (SELECT 1 FROM decisions WHERE submission_id=id)`
	);
	const jobs = await rows<{ id: string; final: number }>(
		db,
		'SELECT id,after_time<=unixepoch() AS final FROM waiting_removals'
	);
	let failed = 0;
	for (const { id, final } of jobs) {
		try {
			check(/^web-[0-9a-f]{64}$/.test(id));
			await files.erasePrefix(id + '/');
			if (final) await rows(db, 'DELETE FROM waiting_removals WHERE id=?', id);
		} catch {
			failed++;
		}
	}
	return failed;
}
