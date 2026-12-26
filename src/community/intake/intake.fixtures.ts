import { adapter, databaseFor, images } from '../offline.fixtures.ts';
import { check } from '../mirror/checks.ts';
import { uploadID } from './keys.ts';
import type { Intake } from './intake.ts';
import type { Part } from './parts.ts';

// A local stand-in only. There is deliberately no network implementation
// or binding to a reader, publication database or identity provider.
export async function rehearsal() {
	const db = databaseFor('waiting');
	const clock = { time: 1800000000 };
	db.function('unixepoch', () => clock.time);
	const objects = new Map<string, Part>();
	const counts = new Map<string, number>();
	const challenges = new Set<string>();
	const issue = () => {
		const token = crypto.randomUUID();
		challenges.add(token);
		return token;
	};
	const env: Intake = {
		secret: await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
		db: adapter(db),
		now: () => clock.time,
		images: { ...images },
		allow(network) {
			const bucket = network + '/' + String(Math.floor(clock.time / 60));
			const count = (counts.get(bucket) ?? 0) + 1;
			counts.set(bucket, count);
			return Promise.resolve(count <= 120);
		},
		challenge: (token) => Promise.resolve(challenges.delete(token)),
		files: {
			get: (key) => Promise.resolve(objects.get(key) ?? null),
			create(key, part) {
				if (objects.has(key)) return Promise.resolve(false);
				objects.set(key, part);
				return Promise.resolve(true);
			},
			erasePrefix(prefix) {
				for (const key of objects.keys()) if (key.startsWith(prefix)) objects.delete(key);
				return Promise.resolve();
			}
		},
		async withdraw(id, key) {
			check((await uploadID(key)) === id);
			// A staged reviewer can replace this stand-in. Without it no live
			// publication can be safely withdrawn or acknowledged here.
			check(
				!db.prepare("SELECT 1 FROM decisions WHERE submission_id=? AND action='publish'").get(id)
			);
			db.exec('BEGIN');
			try {
				db.prepare(
					"INSERT OR IGNORE INTO decisions VALUES (?,'withdraw','author',unixepoch())"
				).run(id);
				db.prepare('DELETE FROM submissions WHERE id=?').run(id);
				db.exec('COMMIT');
			} catch (error) {
				db.exec('ROLLBACK');
				throw error;
			}
			await env.files.erasePrefix(id + '/');
		}
	};
	return { env, clock, db, objects, issue };
}
