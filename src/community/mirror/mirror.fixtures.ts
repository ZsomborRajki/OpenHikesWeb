import { createHash } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import sharp from 'sharp';
import { migrate } from '../migrations.fixtures.ts';
import { check, fields, list, string } from './checks.ts';
import type { Catalog } from './catalog.ts';
import type { Files, Images, Services } from './files.ts';
import type { Source } from './publications.ts';

export const start = 1800000000;
const location = { latitude: 45, longitude: 10 };

function adapter(db: DatabaseSync): Catalog {
	return {
		prepare(sql) {
			let values: SQLInputValue[] = [];
			return {
				bind(...args) {
					values = args;
					return this;
				},
				all() {
					return Promise.resolve({ results: db.prepare(sql).all(...values) });
				}
			};
		}
	};
}

function digest(data: Uint8Array) {
	return createHash('sha256').update(data).digest('hex');
}

export function bytes(value: unknown) {
	return new TextEncoder().encode(JSON.stringify(value));
}

const images: Images = {
	async jpeg(input, width) {
		const image = sharp(input, { limitInputPixels: 1600 * 1600, failOn: 'warning' });
		const meta = await image.metadata();
		check(meta.width <= 1600 && meta.height <= 1600 && meta.format === 'jpeg');
		return image
			.rotate()
			.resize(width, width, { fit: 'inside', withoutEnlargement: true })
			.jpeg()
			.toBuffer();
	}
};

export function jpeg(width = 1600) {
	return sharp({ create: { width, height: 32, channels: 3, background: 'orange' } })
		.withExif({ IFD0: { Copyright: 'discard' } })
		.jpeg()
		.toBuffer();
}

export async function setup() {
	const db = migrate('published');
	const clock = { time: start };
	db.function('unixepoch', () => clock.time);
	const objects = new Map<string, Uint8Array>();
	const purged: string[] = [];
	const owners = new Map<string, string>();
	const files: Files = {
		list: (root) => Promise.resolve([...objects.keys()].filter((k) => k.startsWith(root))),
		create(key, data, owner) {
			if (objects.has(key)) return Promise.resolve(false);
			objects.set(key, data);
			owners.set(key, owner);
			return Promise.resolve(true);
		},
		eraseOwned(key, owner) {
			if (objects.has(key) && owners.get(key) !== owner) return Promise.resolve(false);
			objects.delete(key);
			owners.delete(key);
			return Promise.resolve(true);
		},
		erase(keys) {
			for (const key of keys) objects.delete(key);
			return Promise.resolve();
		},
		purge(generation) {
			purged.push(generation);
			return Promise.resolve();
		}
	};
	const cloud = await records();
	let next = 0;
	let nonce = 0;
	const env: Services = {
		files,
		images: { ...images },
		db: adapter(db),
		source: cloud.source,
		now: () => clock.time,
		digest: (data) => Promise.resolve(digest(data)),
		ownerNonce: () => (++nonce).toString(16).padStart(32, 'f'),
		generation: () => (++next).toString(16).padStart(32, '0')
	};
	return { env, clock, objects, owners, purged, db, ...cloud };
}

interface RecordData {
	recordName: string;
	recordType: string;
	recordChangeTag: string;
	values: Record<string, unknown>;
}
async function records() {
	const assets = new Map<string, Uint8Array>();
	function asset(id: string, data: Uint8Array) {
		const downloadURL = 'https://assets.invalid/' + id;
		assets.set(downloadURL, data);
		return { downloadURL, fileChecksum: digest(data), size: data.length };
	}
	const records = new Map<string, RecordData>();
	function add(recordType: string, recordName: string, values: Record<string, unknown>) {
		const row = { recordType, recordName, recordChangeTag: 'one', values };
		records.set(recordName, row);
		return row;
	}
	const photo = asset('photo', await jpeg());
	const common = {
		authorID: 'creator',
		authorName: 'Test',
		publishedAt: start * 1000,
		photoCount: 1
	};
	const hike = add('CommunityHike', 'old', {
		...common,
		title: 'Test trail',
		hikeDate: start * 1000,
		location,
		submission: { recordName: 'submission' }
	});
	const submission = add('CommunityHikeSubmission', 'submission', {
		route: asset('line', bytes({ route: [location, { ...location, latitude: 46 }] })),
		routeOutline: '_p~iF~ps|U_ulLnnqC',
		trackDescription: 'Note',
		photos: [photo],
		photoPins: asset('pins', bytes([{ capturedAt: 123, ...location, placeID: 'discard' }]))
	});
	const listing = 'old';
	const contribution = add('CommunityPhotoContribution', 'set', {
		...common,
		listing,
		photoSubmission: { recordName: 'extra' }
	});
	const extra = add('CommunityPhotoSubmission', 'extra', {
		listing,
		takenOn: start * 1000,
		photos: [photo]
	});
	return {
		...server(assets, records),
		records,
		hike,
		submission,
		contribution,
		extra,
		asset,
		assets,
		add
	};
}

function server(assets: Map<string, Uint8Array>, records: Map<string, RecordData>) {
	const queries: string[] = [];
	const lookups: string[] = [];
	const omitted = new Set<string>();
	const source: Source = {
		authorID: (creator) => Promise.resolve(digest(bytes(['cloudkit', creator]))),
		probe(file) {
			const data = assets.get(file.downloadURL);
			check(data !== undefined);
			return Promise.resolve({ size: data.length, fileChecksum: digest(data) });
		},
		verifiedBytes(file, limit) {
			const data = assets.get(file.downloadURL);
			check(data !== undefined && data.length <= limit && digest(data) === file.fileChecksum);
			return Promise.resolve(data);
		},
		post: (path, body) => {
			if (path === 'records/query') {
				const query = fields(body.query);
				const recordType = string(query.recordType);
				check(JSON.stringify(query.sortBy) === '[{"fieldName":"publishedAt","ascending":false}]');
				queries.push(recordType);
				const all = [...records.values()].filter(
					(r) => r.recordType === recordType && !omitted.has(r.recordName)
				);
				const from = Number(body.continuationMarker ?? 0);
				return Promise.resolve({
					records: all.slice(from, from + 1),
					...(all.length > from + 1 ? { continuationMarker: String(from + 1) } : {})
				});
			}
			const response = list(body.records).map((request) => {
				const recordName = string(fields(request).recordName);
				lookups.push(recordName);
				const row = records.get(recordName);
				if (!row) return { recordName, reason: 'missing', serverErrorCode: 'NOT_FOUND' };
				const values = Object.entries(row.values).filter(([key]) =>
					list(body.desiredKeys).includes(key)
				);
				return {
					...row,
					created: { timestamp: start * 1000 },
					fields: Object.fromEntries(values.map(([key, value]) => [key, { value }]))
				};
			});
			return Promise.resolve({ records: response });
		}
	};
	return { source, queries, lookups, omitted };
}
