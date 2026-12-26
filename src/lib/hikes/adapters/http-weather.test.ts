import { describe, it, expect } from 'vitest';
import { httpWeather } from './http-weather.ts';
import { snapshot, noon } from '../weather.fixtures.ts';

const signal = new AbortController().signal;
const at = { latitude: 45.657, longitude: -93.789 };

describe('weather from the Worker', () => {
	it('sends only rounded coordinates in a private body', async () => {
		for (const value of [
			snapshot(),
			snapshot('unavailable'),
			snapshot([
				{
					issuer: 'NWS',
					headline: 'Rain',
					expires: noon + 300000,
					area: 'County',
					instruction: 'Stay in',
					description: 'Heavy rain'
				}
			])
		]) {
			const read = httpWeather((path, options) => {
				expect(path).toBe('/api/weather');
				expect(options).toMatchObject({
					method: 'POST',
					body: '{"latitude":45.66,"longitude":-93.79}',
					referrerPolicy: 'no-referrer',
					cache: 'no-store'
				});
				return Promise.resolve(Response.json(value));
			});
			expect(await read(at, signal)).toEqual(value);
		}
	});

	it('leaves out refused, malformed, incomplete or stale answers', async () => {
		for (const answer of [
			new Response(null, { status: 503 }),
			new Response('bad'),
			Response.json({}),
			Response.json({ ...snapshot(), hours: [] }),
			Response.json({ ...snapshot(), checked: noon + 86400000 })
		]) {
			expect(await httpWeather(() => Promise.resolve(answer))(at, signal)).toBeNull();
		}
	});
});
