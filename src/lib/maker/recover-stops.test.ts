import { describe, it, expect } from 'vitest';
import { recoverStops } from './recover-stops.ts';
import { KINDS } from '#lib/places/place-square.ts';

const signal = new AbortController().signal;
const point = { latitude: 47, longitude: 180 };
const name = { ...point, longitude: -180, name: 'Town', kind: 'town' };
const empty = () => Promise.resolve({ rows: [], partial: false });
describe('stop name recovery', () => {
	it('queries both sides of rounding boundaries once and yields while matching locally', async () => {
		const ids: string[] = [];
		let turns = 0;
		const result = await recoverStops([point, point], {
			signal,
			read: empty,
			names: (id) => {
				ids.push(id);
				return Promise.resolve(id === 'q547x1439' ? [name] : []);
			},
			pause: () => {
				turns++;
				return Promise.resolve();
			}
		});
		expect(ids).toEqual(['q548x0', 'q548x1439', 'q547x0', 'q547x1439']);
		expect(turns).toBe(1);
		expect(result).toMatchObject({ partial: false, places: [{ name: 'Town' }] });
	});
	it('prefers the place archive and requests only unresolved names', async () => {
		const place = {
			...name,
			id: '0/1',
			kind: KINDS[0],
			tags: new Map<string, string>(),
			box: { north: 47, south: 47, east: -180, west: -180 }
		};
		const result = await recoverStops([point], {
			signal,
			read: () => Promise.resolve({ partial: false, rows: [{ place, meters: 0, off: null }] }),
			names: () => Promise.reject(new Error()),
			pause: () => undefined
		});
		expect(result).toMatchObject({ partial: false, places: [{ symbol: 'summit' }] });
	});
	it('finishes after the fallback names every stop, even if a places tile failed', async () => {
		const requests: string[] = [];
		const result = await recoverStops([point, point], {
			signal,
			read: () => Promise.resolve({ partial: true, rows: [] }),
			names: (id) => {
				requests.push(id);
				return Promise.resolve([name]);
			},
			pause: () => undefined
		});
		expect(result).toMatchObject({ partial: false, places: [{ name: 'Town' }] });
		expect(requests).toEqual(['q548x0']);
	});
	it('keeps partial answers and bounds failures and cancellations', async () => {
		let asks = 0;
		const points = Array.from({ length: 30 }, (_, i) => ({ ...point, longitude: i }));
		const sources = {
			signal,
			read: () => Promise.reject(new Error()),
			names: () => {
				asks++;
				return Promise.reject(new Error());
			},
			pause: () => undefined
		};
		expect((await recoverStops(points, sources)).partial).toBe(true);
		expect(asks).toBe(16);
		expect((await recoverStops(points, { ...sources, signal: AbortSignal.abort() })).partial).toBe(
			true
		);
		expect(asks).toBe(16);
	});
});
