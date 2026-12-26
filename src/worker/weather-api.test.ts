import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it, expect } from 'vitest';
import { route, type WorkerRuntime } from './router.ts';
import { CountingLimiter, MemoryBucket, MemoryCache, sha256 } from './worker.fixtures.ts';
import { type WeatherBudget, reserveCall } from './weather-budget.ts';
import { mayCover } from './nws-coverage.ts';
import { alerts } from './nws-alerts.ts';
import { forecast } from './open-meteo.ts';
import type { Weather } from '#lib/hikes/weather.ts';

const midnight = Date.parse('2026-12-26T00:00Z');
const at = { latitude: 47.729213, longitude: 12.87442 };
const us = { latitude: 40.714, longitude: -74.009 };

function quota() {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync(new URL('../../scripts/weather-budget.sql', import.meta.url), 'utf8'));
	const database: WeatherBudget = {
		prepare(sql) {
			const statement = db.prepare(sql);
			return {
				bind(period) {
					return { first: () => Promise.resolve(statement.get({ '1': period }) ?? null) };
				}
			};
		}
	};
	return { db, database };
}

function provider(date = midnight, offset = 3600) {
	const start = date / 1000 - offset;
	const time = Array.from({ length: 7 }, (_, i) => start + i * 86400);
	return {
		timezone: 'Europe/Vienna',
		utc_offset_seconds: offset,
		daily: {
			time,
			weather_code: time.map(() => 63),
			temperature_2m_min: time.map(() => -2),
			temperature_2m_max: time.map(() => 4),
			wind_speed_10m_max: time.map(() => 15),
			sunrise: time.map((day) => day + 27000),
			sunset: time.map((day) => day + 57600)
		},
		hourly: {
			time: Array.from({ length: 168 }, (_, i) => start + i * 3600),
			weather_code: Array<number>(168).fill(2),
			temperature_2m: Array<number>(168).fill(0),
			wind_speed_10m: Array<number>(168).fill(10),
			precipitation_probability: Array<number | null>(168).fill(null)
		}
	};
}

function worker(answer: unknown = provider()) {
	const { database, db } = quota();
	const asked: Request[] = [];
	const pending: Promise<unknown>[] = [];
	const cache = new MemoryCache();
	const runtime = {
		bindings: {
			WEATHER_BUDGET: database,
			WEATHER_READS: new CountingLimiter(),
			CACHE_KEY: 'fixture',
			HIKE_LINKS: new MemoryBucket(),
			LINK_WRITES: new CountingLimiter(),
			LINK_READS: new CountingLimiter(),
			CLOUDKIT_CONTAINER: 'test',
			CLOUDKIT_ENVIRONMENT: 'development'
		},
		cache,
		waitUntil: (p: Promise<unknown>) => {
			pending.push(p);
		},
		fetch: (request: Request) => {
			asked.push(request);
			return Promise.resolve(answer instanceof Response ? answer : Response.json(answer));
		},
		files: { fetch: () => Promise.reject(new Error('unexpected shell')) },
		digest: sha256,
		subtle: crypto.subtle,
		now: () => midnight
	} satisfies WorkerRuntime;
	return { asked, pending, cache, runtime, db };
}

function post(value: unknown = at, path = '') {
	return new Request('https://openhikes.app/api/weather' + path, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			cookie: 'session',
			'cf-connecting-ip': '192.0.2.1'
		},
		body: JSON.stringify(value)
	});
}

const warning = {
	id: 'issued',
	status: 'Actual',
	event: 'Flood',
	description: 'First line\nSecond line',
	instruction: 'Move uphill.',
	expires: '2026-12-26T01:00Z'
};

describe('weather at the middle of a route', () => {
	it('sends one rounded point, no visitor information and ten variables, then reuses only the private forecast', async () => {
		const { runtime, asked, pending, cache } = worker();
		const result = await route(post(), runtime);
		expect(result.headers.get('cache-control')).toBe('no-store');
		expect(await result.json()).toMatchObject({ warnings: 'outside', zone: 'Europe/Vienna' });
		await Promise.all(pending);
		expect(cache.stored.size).toBe(1);
		const [key = ''] = [...cache.stored.keys()];
		expect(key).toMatch(/^https:\/\/weather-v2-cache\.openhikes\.app\/[a-f0-9]{64}$/);
		expect(cache.stored.get(key)?.cacheControl).toBe('max-age=1800');
		const saved = (await (await route(post(), runtime)).json()) as Weather;
		expect(saved.hours).toHaveLength(24);
		expect(saved.days).toHaveLength(7);
		expect(asked).toHaveLength(1);
		const [request] = asked;
		const url = new URL(request?.url ?? '');
		expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
		expect(url.searchParams.get('timeformat')).toBe('unixtime');
		expect(url.searchParams.get('latitude')).toBe('47.73');
		expect(url.searchParams.get('longitude')).toBe('12.87');
		expect(url.searchParams.get('forecast_days')).toBe('7');
		expect(
			['daily', 'hourly'].flatMap((k) => url.searchParams.get(k)?.split(',') ?? [])
		).toHaveLength(10);
		expect(request?.redirect).toBe('manual');
		expect(request?.headers.get('cookie')).toBeNull();
		expect(request?.headers.get('cf-connecting-ip')).toBe('0.0.0.0');
		runtime.bindings.CACHE_KEY = 'rotated';
		await route(post(), runtime);
		expect(asked).toHaveLength(2);
	});

	it('rejects invalid, oversized, foreign and query inputs before any lookup', async () => {
		const { runtime, asked } = worker();
		for (const point of [
			null,
			{},
			'x'.repeat(1025),
			{ ...at, latitude: 91 },
			{ ...at, longitude: '12' }
		]) {
			expect((await route(post(point), runtime)).status).toBe(400);
		}
		expect((await route(post(at, '?at=secret'), runtime)).status).toBe(400);
		expect((await route(post(at, '/more'), runtime)).status).toBe(404);
		const cross = post();
		cross.headers.set('origin', 'https://other.invalid');
		expect((await route(cross, runtime)).status).toBe(403);
		expect((await route(new Request(post().url), runtime)).status).toBe(405);
		runtime.bindings.WEATHER_READS = new CountingLimiter(0);
		expect((await route(post(), runtime)).status).toBe(429);
		runtime.bindings.CACHE_KEY = '';
		expect((await route(post(), runtime)).status).toBe(503);
		expect(asked).toHaveLength(0);
	});

	it('counts attempts, never caches failures and fails closed on a broken database', async () => {
		for (const answer of [
			new Response('', { status: 302, headers: { location: 'https://other.invalid' } }),
			new Response('', { status: 429 }),
			{},
			new Response('x'.repeat(65537))
		]) {
			const { runtime, db, asked, cache } = worker(answer);
			expect((await route(post(), runtime)).status).toBe(503);
			expect(db.prepare('SELECT calls FROM weather_calls').get()).toMatchObject({ calls: 1 });
			db.exec('UPDATE weather_calls SET calls=400');
			expect((await route(post(), runtime)).status).toBe(429);
			db.close();
			expect((await route(post(), runtime)).status).toBe(503);
			expect(asked).toHaveLength(1);
			expect(cache.stored.size).toBe(0);
		}
	});

	it('reserves one of the last available calls across midnight, an hour and a day', async () => {
		for (const [age, calls] of [
			[1, 400],
			[12, 4000],
			[288, 8500]
		] as const) {
			const { db, database } = quota();
			const period = midnight / 300000 - age;
			db.prepare('INSERT INTO weather_calls VALUES (?,?,?)').run(period % 289, period, calls - 1);
			const results = await Promise.all(
				Array.from({ length: 4 }, () => reserveCall(database, () => midnight))
			);
			expect(results.filter(Boolean)).toHaveLength(1);
			expect(await reserveCall(database, () => midnight - 1)).toBe(false);
			expect(await reserveCall(database, () => midnight + 300000)).toBe(true);
		}
		const { database } = quota();
		let now = midnight;
		expect(await reserveCall(database, () => (now += 30000))).toBe(false);
	});

	it('reads warning updates even on a forecast cache hit and isolates a broken warning service', async () => {
		const { runtime, pending, asked } = worker();
		const send = runtime.fetch;
		runtime.fetch = (request) => {
			if (!request.url.startsWith('https://api.weather.gov/')) return send(request);
			asked.push(request);
			return Promise.resolve(Response.json({ features: [{ properties: warning }] }));
		};
		const first = await route(post(us), runtime);
		expect(await first.json()).toMatchObject({
			warnings: [{ description: warning.description, instruction: warning.instruction }]
		});
		expect(new URL(asked[1]?.url ?? '').searchParams.get('point')).toBe('40.71,-74.01');
		await Promise.all(pending);
		expect(asked[1]?.redirect).toBe('manual');
		runtime.now = () => midnight + 29999;
		expect(await (await route(post(us), runtime)).json()).toMatchObject({
			checked: midnight,
			served: midnight + 29999
		});
		expect(asked).toHaveLength(2);
		runtime.now = () => midnight + 30000;
		runtime.fetch = send;
		const second = await route(post(us), runtime);
		expect(await second.json()).toMatchObject({ warnings: 'unavailable' });
		expect(asked).toHaveLength(3);
	});

	it('does not share outstanding provider IO across requests or issue concurrent identical alert checks', async () => {
		const { runtime, pending, asked } = worker();
		const started = Promise.withResolvers<undefined>();
		const release = Promise.withResolvers<Response>();
		const send = runtime.fetch;
		runtime.fetch = (request) => {
			if (!request.url.startsWith('https://api.weather.gov/')) return send(request);
			asked.push(request);
			started.resolve(undefined);
			return release.promise;
		};
		const first = route(post(us), runtime);
		await started.promise;
		await Promise.all(pending);
		const second = await route(post(us), runtime);
		expect(await second.json()).toMatchObject({ warnings: 'unavailable' });
		expect(asked).toHaveLength(2);
		release.resolve(Response.json({ features: [] }));
		expect(await (await first).json()).toMatchObject({ warnings: [] });
	});

	it('keeps new issues and drops cancellations, superseded issues, tests and expired messages', () => {
		const updated = {
			...warning,
			id: 'update',
			messageType: 'Update',
			references: [{ identifier: 'issued' }]
		};
		const collection = (...items: unknown[]) => ({
			features: items.map((properties) => ({ properties }))
		});
		expect(alerts(collection(warning, updated, { status: 'Test' }), midnight)).toHaveLength(1);
		expect(alerts(collection(warning, { ...updated, messageType: 'Cancel' }), midnight)).toEqual(
			[]
		);
		expect(() => alerts(collection(warning), midnight + 3600000)).toThrow();
		const ongoing = { ...warning, ends: '2026-12-26T04:00Z' };
		expect(() => alerts(collection(ongoing), midnight + 3600000)).toThrow();
		expect(alerts(collection(ongoing), midnight)).toMatchObject([
			{ ends: midnight + 14400000, expires: midnight + 3600000 }
		]);
		expect(() => alerts(collection({ ...ongoing, ends: 'bad' }), midnight)).toThrow();
		for (const broken of [
			{},
			{ ...warning, status: 'broken' },
			{ ...warning, expires: null },
			{ ...warning, description: 3 },
			{ ...updated, references: [{}] }
		]) {
			expect(() => alerts(collection(broken), midnight)).toThrow();
		}
		expect(() => alerts({ pagination: {}, features: [] }, midnight)).toThrow();
	});

	it('covers the U.S. and its territories without checking distant or neighboring cities', () => {
		for (const [latitude, longitude] of [
			[52, 180],
			[52, 175],
			[60, -150],
			[21, -158],
			[18, -66],
			[13.5, 145],
			[-14, -170]
		] as const)
			expect(mayCover({ latitude, longitude })).toBe(true);
		for (const [latitude, longitude] of [
			[49.28, -123.12],
			[43.65, -79.38],
			[19.43, -99.13],
			[48, 16]
		] as const)
			expect(mayCover({ latitude, longitude })).toBe(false);
	});

	it('uses the fixed calendar and the actual local instants across both clock changes', () => {
		const spring = Date.parse('2026-03-29T00:00Z');
		const fall = Date.parse('2026-10-25T00:00Z');
		const forward = forecast(provider(spring), spring);
		expect(forward.hours).toHaveLength(23);
		expect(forward.hours[2]?.time).toBe('03:00');
		expect(forward.days[1]).toMatchObject({ day: '2026-03-30', sunrise: '08:30', sunset: '17:00' });
		const back = forecast(provider(fall, 7200), fall);
		expect(back.hours).toHaveLength(25);
		expect(back.hours[3]?.time).toBe('02:00');
		expect(back.days[1]).toMatchObject({ day: '2026-10-26', sunrise: '06:30' });
		const partial = forecast(provider(fall), fall + 7200000);
		expect(partial.hours[0]?.time).toBe('01:00');
		expect(partial.hours).toHaveLength(24);
		expect(forecast(provider(spring, 7200), spring + 7200000).hours).toHaveLength(23);
	});

	it('suppresses polar midnight placeholders and preserves a real single event', () => {
		const raw = provider();
		raw.daily.sunrise = raw.daily.time;
		raw.daily.sunset = raw.daily.time;
		expect(forecast(raw, midnight).days[0]).toMatchObject({ sunrise: null, sunset: null });
		raw.daily.sunset = provider().daily.sunset;
		expect(forecast(raw, midnight).days[0]).toMatchObject({ sunrise: null, sunset: '16:00' });
	});

	it('limits even a quiet report to 30 seconds and shortens the cache for an imminent hazard end', async () => {
		for (const seconds of [12, 30]) {
			const { runtime, pending, cache, asked } = worker();
			const send = runtime.fetch;
			runtime.fetch = (request) => {
				if (!request.url.startsWith('https://api.weather.gov/')) return send(request);
				asked.push(request);
				const features =
					seconds === 30 ? [] : [{ properties: { ...warning, ends: '2026-12-26T00:00:12Z' } }];
				return Promise.resolve(Response.json({ features }));
			};
			await route(post(us), runtime);
			await Promise.all(pending);
			const entry = [...cache.stored.entries()].find(([key]) =>
				key.startsWith('https://nws-v1-cache.openhikes.app/')
			);
			expect(entry?.[1].cacheControl).toBe('max-age=' + String(seconds));
			await route(post(us), runtime);
			expect(asked).toHaveLength(2);
			runtime.now = () => midnight + seconds * 1000;
			await route(post(us), runtime);
			expect(asked).toHaveLength(3);
		}
	});

	it('reads the local date and polar nights and rejects incomplete or impossible readings', () => {
		const raw = provider();
		const night = { ...raw, daily: { ...raw.daily, sunrise: raw.daily.time.map(() => null) } };
		expect(forecast(night, midnight - 60000).days[0]?.sunrise).toBeNull();
		expect(() => forecast(raw, midnight - 7200000)).toThrow();
		raw.hourly.precipitation_probability[0] = 50;
		raw.hourly.time = raw.hourly.time.slice(0, 22);
		expect(() => forecast(raw, midnight)).toThrow();
		raw.hourly.time = Array<number>(168).fill(midnight / 1000);
		expect(() => forecast(raw, midnight)).toThrow();
		raw.daily.weather_code[0] = 44;
		expect(() => forecast(raw, midnight)).toThrow();
		raw.daily.weather_code[0] = 100;
		expect(() => forecast(raw, midnight)).toThrow();
	});
});
