import { afterEach, describe, expect, it, vi } from 'vitest';
import { surface } from '../relief/relief.fixtures.ts';
import { reliefImage } from './relief-image.ts';

class RecordingCanvas {
	readonly context = {
		canvas: this,
		putImageData: vi.fn(),
		drawImage: vi.fn(),
		scale: vi.fn(),
		beginPath: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		closePath: vi.fn(),
		stroke: vi.fn(),
		translate: vi.fn(),
		rotate: vi.fn(),
		strokeText: vi.fn(),
		fillText: vi.fn()
	};
	readonly width: number;
	constructor(width: number) {
		this.width = width;
	}
	getContext() {
		return this.context;
	}
}
const bitmap = vi.fn((canvas: RecordingCanvas) => Promise.resolve(canvas));
async function draw(zoom: number, feet = false) {
	vi.stubGlobal('createImageBitmap', bitmap);
	vi.stubGlobal('OffscreenCanvas', RecordingCanvas);
	vi.stubGlobal(
		'ImageData',
		class {
			readonly data: Uint8ClampedArray;
			constructor(data: Uint8ClampedArray) {
				this.data = data;
			}
		}
	);
	const grid = surface((x, y) => Math.max(1, 151 - 6 * Math.hypot(x - 16, y - 16)), zoom);
	return (await reliefImage(grid, true, feet)) as unknown as RecordingCanvas;
}
afterEach(() => vi.unstubAllGlobals());

describe('the terrain worker’s image', () => {
	it('scales the extended hillside under both contour weights and a height figure', async () => {
		const { context, width } = await draw(15);
		expect(bitmap).toHaveBeenCalledWith(context.canvas, { premultiplyAlpha: 'premultiply' });
		expect(width).toBe(512);
		expect(context.scale).toHaveBeenCalledWith(2, 2);
		expect(context.drawImage).toHaveBeenCalledWith(expect.any(RecordingCanvas), -64, -64, 384, 384);
		expect(context.closePath).toHaveBeenCalled();
		expect(context.lineTo).toHaveBeenCalled();
		expect(context.stroke).toHaveBeenCalledTimes(2);
		expect(context.strokeText).toHaveBeenCalledWith('100', 0, 0);
		expect(context.fillText).toHaveBeenCalledWith('100', 0, 0);
		const imperial = await draw(15, true);
		expect(imperial.context.fillText).toHaveBeenCalledWith('400', 0, 0);
	});
	it('draws just the shading at the widest zoom', async () => {
		const { context } = await draw(11);
		expect(context.drawImage).toHaveBeenCalledOnce();
		expect(context.moveTo).not.toHaveBeenCalled();
		expect(context.fillText).not.toHaveBeenCalled();
	});
	it('reports a missing canvas so the worker can return an empty tile', () => {
		vi.stubGlobal(
			'OffscreenCanvas',
			class {
				getContext() {
					return null;
				}
			}
		);
		expect(() =>
			reliefImage(
				surface(() => 0),
				false,
				true
			)
		).toThrow('No canvas');
	});
});
