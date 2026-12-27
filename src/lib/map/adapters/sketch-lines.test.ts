// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_INTERACTION, type MapLine } from '../map-surface.ts';
import { createSketchSurface } from './sketch-map-surface.ts';

const horizontal = [
	{ latitude: 0, longitude: -1 },
	{ latitude: 0, longitude: 1 }
];
const vertical = [
	{ latitude: -1, longitude: 0 },
	{ latitude: 1, longitude: 0 }
];
const route: MapLine = {
	id: 'one',
	pieces: [horizontal],
	color: null,
	role: 'route',
	pattern: 'solid',
	stretches: [],
	pressable: true
};
const routes = Array.from({ length: 101 }, (_, index) => ({ ...route, id: String(index) }));

async function setup() {
	vi.useFakeTimers();
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe = vi.fn();
			disconnect = vi.fn();
		}
	);
	vi.stubGlobal(
		'Path2D',
		class {
			data: string;
			constructor(data: string) {
				this.data = data;
			}
		}
	);
	vi.stubGlobal('devicePixelRatio', 4);
	const strokes: unknown[][] = [];
	const fills: string[] = [];
	const context = {
		isContextLost: vi.fn(() => false),
		fillStyle: '',
		beginPath: vi.fn(),
		arc: vi.fn(),
		fill() {
			fills.push(this.fillStyle);
		},
		strokeStyle: '',
		lineWidth: 0,
		scale: vi.fn(),
		stroke(path: { data: string }) {
			strokes.push([this.strokeStyle, this.lineWidth, path.data]);
		}
	};
	const get = vi
		.spyOn(HTMLCanvasElement.prototype, 'getContext')
		.mockReturnValue(context as unknown as CanvasRenderingContext2D);
	const host = document.createElement('div');
	document.body.append(host);
	const map = await createSketchSurface(host, { south: -1, north: 1, west: -1, east: 1 });
	const sheet = host.querySelector('.sketch-map');
	if (!(sheet instanceof HTMLElement)) throw Error('Missing sheet');
	Object.defineProperties(sheet, { clientWidth: { value: 200 }, clientHeight: { value: 200 } });
	sheet.style.cssText =
		'--route-width:5px;--route-casing-width:8px;--route-color:green;--map-emphasis:orange;--route-casing-color:black;';
	const hits: string[] = [];
	map.setInteraction({ ...NO_INTERACTION, onLinePress: ({ lineId }) => hits.push(lineId) });
	const press = () => sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
	return { map, sheet, strokes, hits, press, get, context, fills };
}

afterEach(() => {
	document.body.replaceChildren();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('sketch collections', () => {
	it('draws each casing and stroke once and only presses the top painted, pressable route', async () => {
		const { map, sheet, strokes, hits, press, context } = await setup();
		map.setLines([
			...routes,
			{ ...route, id: 'crossing', pieces: [vertical], color: '#101010' },
			{ ...route, pressable: false, emphasized: true }
		]);
		expect(sheet.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
		expect(context.scale).toHaveBeenCalledWith(2, 2);
		press();
		expect(hits).toEqual([]);
		vi.advanceTimersToNextFrame();
		expect(strokes).toHaveLength(80);
		press();
		expect(hits).toEqual(['39']);
		vi.runAllTimers();
		press();
		expect(hits).toEqual(['39', 'crossing']);
		expect(strokes).toHaveLength(206);
		const path = 'M0.0,100.0 L200.0,100.0';
		expect(strokes.slice(0, 2)).toEqual([
			['black', 8, path],
			['green', 5, path]
		]);
		expect(strokes.slice(-3)).toEqual([
			['#101010', 5, 'M100.0,200.0 L100.0,0.0'],
			['black', 8, path],
			['orange', 5, path]
		]);
		map.destroy();
	});
	it('abandons stale groups after zoom, appearance, replacement and teardown', async () => {
		const { map, sheet, strokes, press, hits } = await setup();
		map.setLines(routes);
		vi.advanceTimersToNextFrame();
		map.zoomBy(1);
		press();
		expect(hits).toEqual([]);
		sheet.style.setProperty('--route-color', 'lime');
		map.setDark?.(true);
		vi.advanceTimersToNextFrame();
		expect(strokes).toHaveLength(160);
		expect(strokes.at(-1)).toEqual(['lime', 5, 'M-100.0,100.0 L300.0,100.0']);
		map.setLines([...routes, { ...route, role: 'picked' }]);
		expect(sheet.querySelector('canvas')).toBeNull();
		expect(sheet.querySelector('svg')?.lastElementChild?.classList.contains('sketch-picked')).toBe(
			true
		);
		map.setLines(routes);
		map.destroy();
		vi.runAllTimers();
		expect(strokes).toHaveLength(160);
	});
	it('keeps isolated, repeated and rounded points separate under the same casing', async () => {
		const { map, context, strokes, fills } = await setup();
		const a = { latitude: 0, longitude: 0 };
		const b = { latitude: 0.5, longitude: 0.5 };
		const edge = [-1.0002, -0.9998].map((longitude) => ({ latitude: 0.5, longitude }));
		map.setLines([
			...routes,
			{ ...route, pieces: [[a], [b, b], [a, { ...a, longitude: 0.00001 }], edge, vertical] }
		]);
		vi.runAllTimers();
		expect(context.arc.mock.calls).toEqual(
			[4, 2.5].flatMap((radius) => [
				[100, 100, radius, 0, 2 * Math.PI],
				[150, 50, radius, 0, 2 * Math.PI],
				[100, 100, radius, 0, 2 * Math.PI],
				[0, 50, radius, 0, 2 * Math.PI]
			])
		);
		expect(fills).toEqual(['black', 'black', 'black', 'black', 'green', 'green', 'green', 'green']);
		expect(strokes.at(-1)?.[2]).toBe('M100.0,200.0 L100.0,0.0');
		map.destroy();
	});
	it('stops hits on loss and repaints only the current view through fallback and restoration', async () => {
		const { map, context, sheet, hits, press, strokes } = await setup();
		map.setLines(routes);
		vi.advanceTimersToNextFrame();
		const canvas = sheet.querySelector('canvas');
		context.isContextLost.mockReturnValue(true);
		press();
		expect(hits).toEqual([]);
		canvas?.dispatchEvent(new Event('contextlost'));
		expect(sheet.querySelector('canvas')).toBeNull();
		press();
		expect(hits).toEqual([]);
		vi.advanceTimersToNextFrame();
		press();
		expect(hits).toEqual(['39']);
		map.zoomBy(1);
		vi.runAllTimers();
		expect(sheet.querySelectorAll('.sketch-line')).toHaveLength(101);
		expect(strokes).toHaveLength(80);
		context.isContextLost.mockReturnValue(false);
		canvas?.dispatchEvent(new Event('contextrestored'));
		press();
		expect(hits).toEqual(['39']);
		vi.runAllTimers();
		expect(sheet.querySelectorAll('.sketch-line')).toHaveLength(0);
		expect(strokes.at(-1)).toEqual(['green', 5, 'M-100.0,100.0 L300.0,100.0']);
		press();
		expect(hits).toEqual(['39', '100']);
		map.destroy();
	});
	it('retains progressive SVG for dashed and shaded routes and when canvas is unavailable', async () => {
		const { map, sheet, get } = await setup();
		map.setLines([{ ...route, pattern: 'longDashes' }, ...routes]);
		vi.advanceTimersToNextFrame();
		expect(sheet.querySelector('.sketch-line-long-dashes')).not.toBeNull();
		map.setLines([
			{ ...route, stretches: [{ shade: 'easy', coordinates: horizontal }] },
			...routes
		]);
		vi.advanceTimersToNextFrame();
		expect(sheet.querySelector('.sketch-stretch')).not.toBeNull();
		expect(get).not.toHaveBeenCalled();
		get.mockReturnValue(null);
		map.setLines(routes);
		vi.runAllTimers();
		expect(sheet.querySelectorAll('.sketch-line')).toHaveLength(101);
		map.destroy();
	});
});
