import { describe, expect, it } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { corridorSamples, legCorridor } from './trail-graph-corridor.ts';
import { regionsCovering } from './trail-graph-grid.ts';

const START = { latitude: 47.7, longitude: 12.8 };

describe('a leg’s corridor', () => {
	it('is the two ends alone for a leg of 2 km or less', () => {
		const end = { latitude: 47.7179, longitude: 12.8 };

		expect(distanceMeters(START, end)).toBeLessThan(2000);
		expect(legCorridor(START, end)).toEqual([START, end]);
	});

	it('samples a longer leg every 2 km, evenly, the ends left out', () => {
		const end = { latitude: 47.7, longitude: 12.9 };
		const samples = corridorSamples(START, end);

		// About 7.5 km: three samples, a quarter of the way apart.
		expect(samples).toHaveLength(3);
		expect(samples[0]?.longitude).toBeCloseTo(12.825, 10);
		expect(samples[2]?.longitude).toBeCloseTo(12.875, 10);
	});

	it('samples finely enough that no region the straight line crosses is stepped over', () => {
		const end = { latitude: 47.85, longitude: 13.05 };
		const regionsOfALine = regionsCovering(
			Array.from({ length: 1001 }, (_, step) => ({
				latitude: START.latitude + ((end.latitude - START.latitude) * step) / 1000,
				longitude: START.longitude + ((end.longitude - START.longitude) * step) / 1000
			}))
		);

		expect(regionsCovering(legCorridor(START, end))).toEqual(regionsOfALine);
	});

	it('takes no more than 32 samples, whatever the leg', () => {
		expect(corridorSamples(START, { latitude: -40, longitude: -170 })).toHaveLength(32);
	});

	it('takes none between two points that are no places', () => {
		expect(corridorSamples(START, { latitude: Number.NaN, longitude: 0 })).toEqual([]);
	});
});
