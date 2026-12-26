// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { MAP_FOCUS_ID } from '../map-surface.ts';
import { openMap, styleLoaded } from './maplibre-setup.ts';

interface MapOptions {
	pixelRatio: number;
}

const recording = vi.hoisted(() => ({
	settings: vi.fn<(options: MapOptions) => void>(),
	control: vi.fn(),
	canvas: { id: '' },
	ready: false,
	listen: vi.fn<(_: string, finish: () => void) => void>()
}));
vi.mock('maplibre-gl', () => ({
	Map: class {
		constructor(options: MapOptions) {
			recording.settings(options);
		}
		keyboard = { disableRotation: vi.fn() };
		touchZoomRotate = { disableRotation: vi.fn() };
		isStyleLoaded() {
			return recording.ready;
		}
		once = recording.listen;
		addControl = recording.control;
		getCanvas() {
			return recording.canvas;
		}
	}
}));

function start() {
	const container = { replaceChildren: vi.fn() };
	const bounds = {} as unknown as Parameters<typeof openMap>[1];
	const style = {} as Parameters<typeof openMap>[2];
	const open = () => openMap(container as unknown as HTMLElement, bounds, style, 3);
	return { container, open };
}

describe('opening the map', () => {
	it('restores an empty container when the browser refuses the map', () => {
		const { container, open } = start();
		recording.settings.mockImplementationOnce(() => {
			throw new Error('No WebGL');
		});
		expect(open).toThrow('No WebGL');
		expect(container.replaceChildren).toHaveBeenCalledOnce();
	});
	it('reserves the credits and waits for the style', async () => {
		const { map, credits } = start().open();
		expect(recording.control).toHaveBeenCalledWith(credits, 'top-right');
		expect(recording.canvas.id).toBe(MAP_FOCUS_ID);
		const options = recording.settings.mock.lastCall?.[0];
		expect(options?.pixelRatio).toBe(2);

		const first = styleLoaded(map);
		expect(recording.listen.mock.lastCall?.[0]).toBe('style.load');
		recording.listen.mock.lastCall?.[1]();
		await first;
		recording.ready = true;
		await styleLoaded(map);
		expect(recording.listen).toHaveBeenCalledOnce();
	});
});
