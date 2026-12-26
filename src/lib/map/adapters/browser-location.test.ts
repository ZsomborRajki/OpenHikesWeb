import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserLocation } from './browser-location.ts';

describe('browserLocation', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('requests a single fix and keeps just the point and its accuracy', async () => {
		const coords = { latitude: 45, longitude: 10, accuracy: 25 };
		const getCurrentPosition = vi.fn((answer: (position: unknown) => void) => {
			answer({ coords: { ...coords, altitude: 1234 } });
		});
		vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
		expect(await browserLocation()).toEqual(coords);
		expect(getCurrentPosition).toHaveBeenCalledOnce();
	});

	it.each([
		[1, 'denied'],
		[2, 'unavailable'],
		[3, 'unavailable']
	])('reports browser error %i as %s', async (code, expected) => {
		vi.stubGlobal('navigator', {
			geolocation: {
				getCurrentPosition: (_: unknown, fail: (error: unknown) => void) => {
					fail({ code, PERMISSION_DENIED: 1 });
				}
			}
		});
		expect(await browserLocation()).toBe(expected);
	});

	it('works without a location API', async () => {
		vi.stubGlobal('navigator', {});
		expect(await browserLocation()).toBe('unavailable');
	});
});
