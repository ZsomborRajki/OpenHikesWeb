import { describe, expect, it } from 'vitest';
import { EARTH_RADIUS_METERS } from '#lib/general/geodesy.ts';
import { SustainedSpeed } from './sustained-speed.ts';
function sample(meters: number, seconds: number) {
	return { latitude: 0, longitude: ((meters / EARTH_RADIUS_METERS) * 180) / Math.PI, seconds };
}

describe('sustained speed', () => {
	it('takes the slowest of three windows, ignoring a repeated time and a missing one', () => {
		const speed = new SustainedSpeed();
		speed.record(sample(0, 0));
		speed.record(sample(60, 30));
		speed.record(sample(999, 30));
		speed.record({ latitude: 40, longitude: 0 });
		speed.record(sample(90, 60));
		speed.record(sample(148, 89));
		expect(speed.maximum).toBeNull();
		speed.record(sample(150, 90));
		expect(speed.maximum).toBeCloseTo(1);
	});
	it.each([
		{ ...sample(60, 60), startsSegment: true },
		{ ...sample(60, 60), inferred: true },
		sample(400, 60)
	])('starts fresh at a pause, inferred leg or drive %j', (boundary) => {
		const speed = new SustainedSpeed();
		speed.record(sample(0, 0));
		speed.record(sample(30, 30));
		speed.record(boundary);
		speed.record(sample(90, 90));
		expect(speed.maximum).toBeNull();
	});
	it('walks a dense file without keeping the whole route in the window', () => {
		const speed = new SustainedSpeed();
		for (let i = 0; i < 150000; i++) speed.record(sample(i / 100, i / 100));
		expect(speed.maximum).toBeCloseTo(1);
	});
});
