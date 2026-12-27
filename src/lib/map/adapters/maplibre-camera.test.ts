import { describe, it, expect, vi } from 'vitest';
import { anchor, areaAt, cameraAt, lineOnGround } from './maplibre-camera.ts';

import { framePadding } from './maplibre-padding.ts';

vi.mock('maplibre-gl', () => ({ LngLat: { convert: (p: unknown) => p } }));

type Camera = Parameters<typeof anchor>[0];
const container = { clientWidth: 400, clientHeight: 800 };
const target = { lng: 180, lat: 48 } as unknown as Parameters<typeof anchor>[1];
const point = { x: 170, y: 240 };
describe('the exposed ground under the camera', () => {
	it('damps opposite corrections to a zoom anchor as the camera center changes elevation', () => {
		const map = {
			getContainer: () => container,
			getTerrain: () => ({ source: 'dem' }),
			calculateAnchoredCameraOptions: vi.fn(() => ({ center: { lng: -179, lat: 50 } })),
			getCenter: () => ({ lng: 179, lat: 46 }),
			jumpTo: vi.fn(),
			project: vi
				.fn()
				.mockReturnValueOnce({ x: 170, y: 284 })
				.mockReturnValueOnce({ x: 170, y: 232 })
				.mockReturnValue(point)
		};
		anchor(map as unknown as Camera, target, point, 13);
		expect(map.calculateAnchoredCameraOptions).toHaveBeenCalledWith({
			anchorLocation: target,
			anchorScreenPoint: [170, 240],
			zoom: 13
		});
		expect(map.jumpTo).toHaveBeenCalledTimes(3);
		expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 48] });
		anchor(map as unknown as Camera, target, { x: 200, y: 400 }, 12);
		expect(map.jumpTo).toHaveBeenLastCalledWith({ center: target, zoom: 12 });
	});
	it('keeps a stop under the ring when zoom crosses a steep slope on a narrow map', () => {
		// In the Alps, moving the center uphill as we zoomed changed its
		// elevation by 234 m. The fifth projection was still five pixels out.
		const errors = [26.9, 25.9, 21.1, 13.6, 4.9, 1.2, 0.15];
		const map = {
			getContainer: () => container,
			getTerrain: () => ({ source: 'dem' }),
			calculateAnchoredCameraOptions: () => ({ center: target }),
			getCenter: () => target,
			jumpTo: vi.fn(),
			project: () => ({ x: point.x, y: point.y + (errors.shift() ?? 0) })
		};
		anchor(map as unknown as Camera, target, point, 14);
		expect(errors).toEqual([]);
		expect(map.jumpTo).toHaveBeenCalledTimes(7);
	});
	it('keeps wrapped pins in the camera world and leaves positive space inside padding', () => {
		const jumpTo = vi.fn();
		const map = {
			getContainer: () => container,
			getTerrain: () => null,
			calculateAnchoredCameraOptions: vi.fn(),
			jumpTo,
			project: ([x, y]: number[]) => ({ x, y }),
			unproject: ([x, y]: number[]) => ({ lng: x, lat: y, wrap: () => ({ lng: x, lat: y }) })
		} as unknown as Camera;
		const insets = { left: 300, right: 100, top: 0, bottom: 0 };
		const pad = framePadding(insets, container as HTMLElement);
		expect(pad.left + pad.right).toBeCloseTo(399);
		expect(areaAt(map, insets, point).center.longitude).toBe(170);
		expect(cameraAt(map, point).project({ longitude: -179, latitude: 46 })).toEqual({
			x: 181,
			y: 46
		});
		expect(lineOnGround(map, [], point)).toBeNull();
		anchor(map, target, point, 10);
		expect(jumpTo).toHaveBeenCalledOnce();
	});
});
