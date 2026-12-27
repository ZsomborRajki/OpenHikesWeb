import { describe, it, expect, vi } from 'vitest';

import { MapLibreGround } from './maplibre-ground.ts';

describe('the terrain camera across style changes', () => {
	it('attaches only to a loaded terrain map and detaches before the source goes away', () => {
		const settled = vi.fn();
		const controls = {
			enable: vi.fn(),
			disable: vi.fn(),
			enableRotation: vi.fn(),
			disableRotation: vi.fn()
		};
		const events = new Map<string, (event?: unknown) => void>();
		const map = {
			on: (name: string, handler: () => void) => events.set(name, handler),
			dragRotate: controls,
			touchPitch: controls,
			touchZoomRotate: controls,
			keyboard: controls,
			addSource: vi.fn(),
			removeSource: vi.fn(),
			setTerrain: vi.fn(),
			getPitch: () => 38,
			getBearing: () => 73,
			jumpTo: vi.fn()
		};
		const ground = new MapLibreGround(
			map as unknown as ConstructorParameters<typeof MapLibreGround>[0],
			'local',
			settled
		);
		ground.choose(true, false);
		expect(ground.active).toBe(false);
		ground.restore();
		ground.choose(true, true);
		expect(map.addSource).toHaveBeenCalledExactlyOnceWith(
			'terrain-ground',
			expect.objectContaining({ tiles: ['local://ground/{z}/{x}/{y}'], minzoom: 11, maxzoom: 14 })
		);
		expect(map.jumpTo).toHaveBeenLastCalledWith({ pitch: 45, bearing: 0 });
		events.get('sourcedata')?.({ sourceId: 'relief', tile: {} });
		events.get('idle')?.();
		expect(settled).not.toHaveBeenCalled();
		events.get('sourcedata')?.({ sourceId: 'terrain-ground', tile: {} });
		events.get('idle')?.();
		events.get('idle')?.();
		expect(settled).toHaveBeenCalledOnce();
		ground.suspend();
		ground.suspend();
		expect(map.jumpTo).toHaveBeenCalledOnce();
		expect(map.setTerrain).toHaveBeenLastCalledWith(null);
		expect(map.setTerrain.mock.invocationCallOrder.at(-1)).toBeLessThan(
			Number(map.removeSource.mock.invocationCallOrder[0])
		);
		ground.restore();
		expect(ground.active).toBe(true);
		expect(map.jumpTo).toHaveBeenLastCalledWith({ pitch: 38, bearing: 73 });
		ground.choose(false, true);
		expect(map.jumpTo).toHaveBeenLastCalledWith({ pitch: 0, bearing: 0 });
		expect(controls.disableRotation).toHaveBeenCalledTimes(4);
		ground.choose(true, true);
		ground.suspend();
		ground.choose(false, false);
		ground.restore();
		expect(map.jumpTo).toHaveBeenLastCalledWith({ pitch: 0, bearing: 0 });
		expect(ground.active).toBe(false);
	});
});
