// Stage in a temporary SQLite file. Rowid order in the finished index
// puts prominent features first without sorting millions of prefix hits.
import {
	createReadStream,
	readFileSync,
	readdirSync,
	openSync,
	closeSync,
	writeFileSync,
	mkdirSync
} from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { inflateRawSync } from 'node:zlib';
import { trailLocation } from '#lib/trails/trail-cell-library.ts';
import { boundedTitle } from '#lib/general/bounded-text.ts';
import { readTrailCell } from '#lib/trails/trail-cell-file.ts';
import { assemble } from '#lib/trails/curated-trail-decoding.ts';
import { entry, statements, type Feature } from './name-index.ts';

async function* places(path: string) {
	const input = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
	for await (const line of input) yield JSON.parse(line) as Feature;
}

async function* trails(path: string) {
	for (const file of readdirSync(path).sort()) {
		if (!file.endsWith('.cell')) continue;
		const cell = await readTrailCell(readFileSync(join(path, file)), (data) =>
			Promise.resolve(inflateRawSync(data))
		);
		if (!cell.ok) throw new Error(file + ': ' + cell.problem);
		for (const relation of cell.relations) {
			const name = boundedTitle(relation.tags.get('name'));
			if (!name || assemble(relation).length < 2) continue;
			const location = trailLocation(relation);
			if (!location) continue;
			yield {
				id: 'r' + String(relation.id),
				tags: { ...Object.fromEntries(relation.tags), name },
				...location.coordinate
			};
		}
	}
}

function* sorted(db: DatabaseSync) {
	for (const row of db
		.prepare('SELECT tuple FROM features ORDER BY importance DESC,rowid')
		.iterate()) {
		yield String(row.tuple);
	}
}

async function* index(table: 'places' | 'trails', source: AsyncIterable<Feature>) {
	const db = new DatabaseSync('');
	db.exec('CREATE TABLE features(importance INTEGER,tuple TEXT); BEGIN');
	const insert = db.prepare('INSERT INTO features VALUES (?,?)');
	let count = 0;
	for await (const feature of source) {
		const row = entry(feature, table === 'trails');
		if (row) for (const tuple of row.tuples) insert.run(row.importance, tuple);
		if (++count % 500000 === 0) process.stderr.write(table + ' ' + String(count) + '\n');
	}
	db.exec('COMMIT');
	process.stderr.write(table + ' ' + String(count) + ' read\n');
	yield* statements(table, sorted(db));
	db.close();
}

async function exportFiles(directory: string, placesFile: string, cells: string) {
	mkdirSync(directory);
	let file = 0,
		bytes = 0;
	const next = () => openSync(join(directory, String(++file).padStart(4, '0') + '.sql'), 'wx');
	let fd = next();
	for (const table of [index('places', places(placesFile)), index('trails', trails(cells))]) {
		for await (const statement of table) {
			if (bytes >= 100000000) {
				closeSync(fd);
				fd = next();
				bytes = 0;
			}
			writeFileSync(fd, statement);
			bytes += Buffer.byteLength(statement);
		}
	}
	closeSync(fd);
}

const [placesFile, cells, directory] = process.argv.slice(2);
if (!placesFile || !cells || !directory)
	throw new Error('Expected places.jsonl cells/ new-output-directory');
await exportFiles(directory, placesFile, cells);
