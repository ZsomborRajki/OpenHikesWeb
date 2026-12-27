import { describe, expect, it, vi } from 'vitest';
import type { HeightsAnswer } from '#lib/elevation/elevation-loader.ts';
import { HikeTrailAnalysis } from '#lib/hikes/hike-trail-analysis.svelte.ts';
import { trailFacts } from './curated-trail-facts.ts';
import type { Answer } from './trail-cell-library.ts';
import { TrailDetail } from './trail-detail.svelte.ts';

const route = [
	{ latitude: 0, longitude: 0 },
	{ latitude: 0, longitude: 0.01 },
	{ latitude: 0, longitude: 0.02 }
];
const trail = {
	relationId: 3,
	name: 'Walk',
	coordinate: { latitude: 0, longitude: 0.01 },
	box: { south: 0, west: 0, north: 0, east: 0.02 },
	lengthMeters: 2224,
	route,
	facts: trailFacts(new Map(), route)
};
const analysis = () => new HikeTrailAnalysis(() => Promise.resolve({ status: 'unavailable' }));

describe('opening a waymarked trail', () => {
	it('uses an assembled row, reading the heights and graph only on opening', async () => {
		const read = vi.fn(() => Promise.resolve<Answer>({ status: 'unavailable' }));
		const heights = vi.fn(() =>
			Promise.resolve<HeightsAnswer>({ status: 'read', heights: [10, 110, 40] })
		);
		const detail = new TrailDetail(read, heights, analysis());
		expect(heights).not.toHaveBeenCalled();
		const opened = detail.open(trail, trail);
		expect(read).not.toHaveBeenCalled();
		expect(detail.elevation).toBe('loading');
		expect(detail.line?.tint).toBe('#AE4CD9');
		expect(detail.line?.figures.ascentMeters).toBeNull();
		await opened;
		expect(detail.elevation).toBe('shown');
		expect(detail.line?.tint).toBe('#AE4CD9');
		expect(detail.measurement.status).toBe('unavailable');
		expect(detail.line?.figures).toMatchObject({
			ascentMeters: 100,
			descentMeters: 70,
			highestMeters: 110,
			lowestMeters: 10
		});
		expect(detail.line?.route[1]).toMatchObject({ elevation: 110 });
	});
	it('only reports absence on complete coverage and retries after a failure', async () => {
		const read = vi
			.fn<() => Promise<Answer>>()
			.mockRejectedValueOnce(new Error())
			.mockResolvedValueOnce({ status: 'unavailable' })
			.mockResolvedValueOnce({ status: 'partial', trails: [] })
			.mockResolvedValueOnce({ status: 'whole', trails: [] })
			.mockResolvedValueOnce({ status: 'partial', trails: [trail] });
		const detail = new TrailDetail(read, () => Promise.reject(new Error()), analysis());
		for (const status of ['unavailable', 'unavailable', 'unavailable', 'gone', 'shown']) {
			await detail.open(trail);
			expect(detail.state.status).toBe(status);
		}
		expect(detail.elevation).toBe('unavailable');
		expect(detail.line?.route).toBe(route);
	});
	it('discards late answers when the reader moves on', async () => {
		const pending = Promise.withResolvers<Answer>();
		const heights = Promise.withResolvers<HeightsAnswer>();
		const detail = new TrailDetail(
			() => pending.promise,
			() => heights.promise,
			analysis()
		);
		const first = detail.open(trail);
		const second = detail.open(trail, trail);
		detail.stop();
		pending.resolve({ status: 'whole', trails: [] });
		heights.resolve({ status: 'read', heights: [10, 11, 12] });
		await Promise.all([first, second]);
		expect(detail.state.status).toBe('shown');
		expect(detail.line?.figures.ascentMeters).toBeNull();
	});
});
