import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { type WikimediaBudget } from './wikimedia-budget.ts';
import { type WorkerRuntime } from './router.ts';
import { CountingLimiter, MemoryBucket, sha256 } from './worker.fixtures.ts';

export function quota(onPause?: () => Promise<undefined>) {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync(new URL('../../scripts/wikimedia-budget.sql', import.meta.url), 'utf8'));
	const database: WikimediaBudget = {
		prepare(sql) {
			const statement = db.prepare(sql);
			return {
				bind(...values) {
					const params = Object.fromEntries(values.map((value, i) => [String(i + 1), value]));
					return {
						first: async () => {
							if (values[2]) await onPause?.();
							return statement.get(params) ?? null;
						}
					};
				}
			};
		}
	};
	return { db, database };
}

export const start = Date.parse('2026-12-26T00:00Z');

export function worker(...answers: unknown[]) {
	const { db, database } = quota();
	const asked: Request[] = [];
	const stored = new Map<string, Response>();
	const clock = { time: start };
	const runtime = {
		bindings: {
			WEATHER_BUDGET: database,
			PHOTO_READS: new CountingLimiter(),
			PLACE_READS: new CountingLimiter(),
			CACHE_KEY: 'fixture',
			HIKE_LINKS: new MemoryBucket(),
			LINK_WRITES: new CountingLimiter(),
			LINK_READS: new CountingLimiter(),
			CLOUDKIT_CONTAINER: 'test',
			CLOUDKIT_ENVIRONMENT: 'development'
		},
		cache: {
			match(key: Request) {
				return Promise.resolve(stored.get(key.url)?.clone());
			},
			put(key: Request, value: Response) {
				stored.set(key.url, value);
				return Promise.resolve();
			}
		},
		waitUntil: () => undefined,
		fetch: (request: Request) => {
			asked.push(request);
			const answer = answers.shift();
			return Promise.resolve(answer instanceof Response ? answer : Response.json(answer));
		},
		files: { fetch: () => Promise.reject(new Error('unexpected shell')) },
		digest: sha256,
		subtle: crypto.subtle,
		now: () => clock.time
	} satisfies WorkerRuntime;
	return { runtime, asked, stored, db, clock };
}

export function post(path: string, body: unknown) {
	return new Request('https://openhikes.app/api/' + path, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'cf-connecting-ip': '192.0.2.1',
			cookie: 'secret'
		},
		body: JSON.stringify(body)
	});
}

export const thumb =
	'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Blue_lake.jpg/960px-Blue_lake.jpg';
export const attributes = {
	Artist: '<a href="https://example.com/">Fran&#231;ois &amp; Jo</a>',
	LicenseShortName: 'CC BY 4.0',
	License: 'cc-by-4.0',
	LicenseUrl: '//creativecommons.org/licenses/by/4.0/'
};

export function file(
	metadata: Record<string, string> = attributes,
	extra: Record<string, unknown> = {}
) {
	const extmetadata = Object.fromEntries(
		Object.entries(metadata).map(([field, value]) => [field, { value }])
	);
	return {
		pageid: 1,
		title: 'File:Blue lake.jpg',
		imageinfo: [
			{
				mime: 'image/jpeg',
				sha1: 'a'.repeat(40),
				timestamp: '2026-12-01T10:00:00Z',
				width: 2000,
				thumburl: thumb,
				extmetadata,
				...extra
			}
		]
	};
}

export function pages(...items: unknown[]) {
	return { query: { pages: items } };
}
