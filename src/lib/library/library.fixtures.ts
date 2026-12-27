import { aHike } from '#lib/hikes/hike.fixtures.ts';
import type { LibraryHike, Result } from './hike-library.ts';

export function walk(id = 'lake'): LibraryHike {
	return {
		...aHike(),
		id,
		source: { kind: 'file', name: 'lake.gpx', track: 0 },
		startsAt: 1781234567890,
		analysis: {
			surface: {
				totalMeters: 4,
				surveyedFraction: 1,
				shares: [{ category: 'rock', fraction: 1, meters: 4 }]
			},
			difficulty: {
				totalMeters: 4,
				surveyedFraction: 1,
				shares: [{ category: 'hiking', fraction: 1, meters: 4 }]
			},
			surfaceRuns: [{ category: 'rock', end: 4 }],
			difficultyRuns: [
				{
					category: 'hiking',
					coordinates: [
						{ latitude: 41, longitude: 10 },
						{ latitude: 41, longitude: 10.00005 }
					],
					meters: { start: 0, end: 4 }
				}
			]
		}
	};
}
export function value<T>(result: Result<T>) {
	if (!result.ok) throw new Error(result.problem);
	return result.value;
}
