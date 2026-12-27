import type { DatabaseSync } from 'node:sqlite';
import { afterEach } from 'vitest';
import { databaseFor } from './offline.fixtures.ts';

const connections: DatabaseSync[] = [];
export function migrate(database: 'published' | 'waiting') {
	const db = databaseFor(database);
	connections.push(db);
	return db;
}

afterEach(() => {
	for (const db of connections.splice(0)) db.close();
});
