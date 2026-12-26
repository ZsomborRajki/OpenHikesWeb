import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach } from 'vitest';

const connections: DatabaseSync[] = [];

export function migrate(database: 'published' | 'waiting') {
	const db = new DatabaseSync(':memory:');
	connections.push(db);
	const folder = new URL(`./${database}/`, import.meta.url);
	for (const migration of readdirSync(folder).sort()) {
		db.exec(readFileSync(new URL(migration, folder), 'utf8'));
	}
	return db;
}

afterEach(() => {
	for (const db of connections.splice(0)) db.close();
});
