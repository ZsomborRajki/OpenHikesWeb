import { describe, expect, it, vi } from 'vitest';
import { CARTO_SERVER } from '#lib/tiles/tile-manifest.ts';
import { MAP_FOCUS_ID } from '../map-surface.ts';
import { installCredits, openMap, styleLoaded } from './maplibre-setup.ts';

interface MapOptions {
	pixelRatio: number;
	transformRequest: (url: string) => unknown;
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
		getCanvas() {
			return recording.canvas;
		}
		addControl = recording.control;
	},
	AttributionControl: class {
		constructor(readonly options: unknown) {}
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
	it('reserves the active credits, sends only the origin to Carto and waits for the style', async () => {
		const map = start().open();
		expect(recording.canvas.id).toBe(MAP_FOCUS_ID);
		const options = recording.settings.mock.lastCall?.[0];
		expect(options?.pixelRatio).toBe(2);
		const url = CARTO_SERVER + '/11/1000/500.png';
		if (!options) throw new Error('No map options');
		const ask = options.transformRequest;
		expect(ask(url)).toEqual({ url, referrerPolicy: 'strict-origin' });
		const other = CARTO_SERVER + '.example.org/file';
		expect(ask(other)).toEqual({ url: other });
		const plain = installCredits(map, 'openhikes');
		expect(plain).toMatchObject({
			options: { customAttribution: [expect.stringContaining('ESA WorldCover')] }
		});
		expect(installCredits(map, 'terrainDark')).toMatchObject({
			options: {
				customAttribution: [
					expect.stringContaining('ESA WorldCover'),
					expect.stringContaining('Copernicus')
				]
			}
		});
		expect(installCredits(map, 'carto')).toMatchObject({
			options: {
				compact: false,
				customAttribution: [expect.stringContaining('© OpenStreetMap contributors')]
			}
		});
		const first = styleLoaded(map);
		expect(recording.listen.mock.lastCall?.[0]).toBe('style.load');
		recording.listen.mock.lastCall?.[1]();
		await first;
		recording.ready = true;
		await styleLoaded(map);
		expect(recording.listen).toHaveBeenCalledOnce();
	});
});
