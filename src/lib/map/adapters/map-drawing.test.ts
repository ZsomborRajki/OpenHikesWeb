// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { MapDrawing } from './map-drawing.ts';

function sheet() {
	const host = document.createElement('div');
	const hits: Element[] = [];
	Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => hits });
	const move = vi.fn(),
		press = vi.fn(),
		draw = vi.fn(),
		wheel = vi.fn();
	const drawing = new MapDrawing(host, {
		ground: ({ x, y }) => ({ longitude: x / 1000, latitude: y / 1000 }),
		press,
		move,
		wheel
	});
	drawing.listen(draw);
	const svg = host.querySelector('svg');
	const line = host.querySelector('polyline');
	if (!svg || !line) throw new Error('No preview');
	const vertices = vi.fn();
	Object.defineProperty(svg, 'createSVGPoint', { value: () => ({}) });
	Object.defineProperty(svg, 'setPointerCapture', { value: vi.fn() });
	Object.defineProperty(line, 'points', { value: { appendItem: vertices } });
	function pointer(type: string, x: number, id = 1, button = 0) {
		svg?.dispatchEvent(
			new PointerEvent(type, {
				clientX: x,
				clientY: 120,
				pointerId: id,
				isPrimary: id === 1,
				button,
				cancelable: true
			})
		);
	}
	return { hits, host, drawing, pointer, move, press, draw, vertices, svg, wheel };
}
describe('one pointer draws and two move the map', () => {
	it.each(['maplibre-pin', 'sketch-pin'])(
		'passes taps to a %s but lets a stroke begin there',
		(className) => {
			const { pointer, draw, press, host, hits, svg, drawing } = sheet();
			const pin = document.createElement('button');
			pin.className = className;
			const open = vi.fn();
			pin.onclick = open;
			host.append(pin);
			hits.push(svg, pin);
			pointer('pointerdown', 10);
			pointer('pointerup', 10);
			expect(open).toHaveBeenCalledOnce();
			expect(press).not.toHaveBeenCalled();
			pointer('pointerdown', 10);
			pointer('pointerup', 100);
			expect(draw).toHaveBeenCalledOnce();
			expect(open).toHaveBeenCalledOnce();
			drawing.destroy();
		}
	);
	it('keeps ink on the surface until lift and gives one line with its reach', () => {
		const { pointer, draw, press, vertices, drawing } = sheet();
		pointer('pointerdown', 10);
		pointer('pointermove', 17);
		pointer('pointermove', 40);
		pointer('pointermove', 41);
		drawing.listen(draw);
		expect(vertices).toHaveBeenCalledTimes(2);
		expect(draw).not.toHaveBeenCalled();
		pointer('pointerup', 100);
		expect(draw).toHaveBeenCalledExactlyOnceWith(
			[
				{ longitude: 0.01, latitude: 0.12 },
				{ longitude: 0.04, latitude: 0.12 },
				{ longitude: 0.1, latitude: 0.12 }
			],
			expect.closeTo(3335.85, 0)
		);
		expect(press).not.toHaveBeenCalled();
		drawing.destroy();
	});
	it('lets a late second finger take over for zoom and pan with no stray stop', () => {
		const { pointer, draw, press, move, drawing } = sheet();
		pointer('pointerdown', 10);
		pointer('pointermove', 40);
		pointer('pointerdown', 100, 2);
		pointer('pointermove', 160, 2);
		expect(move).toHaveBeenCalledWith({ x: 70, y: 120 }, { x: 100, y: 120 }, 2);
		pointer('pointerup', 160, 2);
		pointer('pointermove', 120);
		pointer('pointerup', 120);
		expect(draw).not.toHaveBeenCalled();
		expect(press).not.toHaveBeenCalled();
		drawing.destroy();
	});
	it.each(['pointercancel', 'lostpointercapture', 'blur', 'keydown', 'wheel'])(
		'drops the line on %s and accepts the next tap',
		(type) => {
			const { pointer, draw, press, drawing, svg, wheel } = sheet();
			pointer('pointerdown', 10);
			pointer('pointermove', 40);
			if (type === 'wheel') {
				svg.dispatchEvent(new WheelEvent(type, { deltaY: -5 }));
				expect(wheel).toHaveBeenCalledWith(-5);
			} else if (type === 'blur' || type === 'keydown') window.dispatchEvent(new Event(type));
			else pointer(type, 40);
			pointer('pointermove', 100);
			pointer('pointerup', 100);
			pointer('pointerdown', 10, 1, 2);
			pointer('pointerup', 10);
			pointer('pointerdown', 10);
			pointer('pointerup', 12);
			expect(press).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 120 });
			expect(draw).not.toHaveBeenCalled();
			drawing.listen(undefined);
			expect(svg.parentElement).toBeNull();
		}
	);
});
