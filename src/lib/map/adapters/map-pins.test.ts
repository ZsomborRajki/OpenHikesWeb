// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { MapMarker } from '../map-surface.ts';
import { labelPin, MapPins, moveOnKeys, pinElement } from './map-pins.ts';

function stop(id: string, longitude: number, overrides: Partial<MapMarker> = {}): MapMarker {
	return {
		id,
		coordinate: { latitude: 47.7, longitude },
		role: 'stop',
		label: `Stop ${id}`,
		symbol: null,
		glyph: id,
		draggable: true,
		...overrides
	};
}

/** Pins drawn into one element, each placed at its longitude, with every hook written down. */
function sheet(): { pins: MapPins<HTMLElement>; parent: HTMLElement; calls: string[] } {
	const parent = document.createElement('div');
	const calls: string[] = [];
	const pins = new MapPins<HTMLElement>({
		create(marker) {
			calls.push(`create ${marker.id}`);
			const pin = pinElement(marker, 'test');
			pin.dataset.at = String(marker.coordinate.longitude);
			parent.append(pin);
			return pin;
		},
		update(pin, marker, isHeld) {
			calls.push(`update ${marker.id}${isHeld ? ' held' : ''}`);
			labelPin(pin, marker, 'test');
			if (!isHeld) pin.dataset.at = String(marker.coordinate.longitude);
		},
		remove(pin) {
			calls.push(`remove ${pin.getAttribute('aria-label') ?? ''}`);
			pin.remove();
		},
		elementOf: (pin) => pin
	});
	return { pins, parent, calls };
}

function labels(parent: HTMLElement): string[] {
	return [...parent.children].map((child) => child.getAttribute('aria-label') ?? '');
}

describe('map pins', () => {
	it('tabs only to places within the uncovered map as the camera and panel move', () => {
		const { pins, parent } = sheet();
		Object.defineProperties(parent, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
		const action = { icon: 'hut', open: () => undefined };
		pins.show([stop('1', 0), stop('hut', 0, { role: 'place', draggable: false, action })]);
		const pin = pins.pinOf('hut');
		const covered = { top: 20, left: 200, bottom: 100, right: 10 };
		for (const [x, y] of [
			[100, 300],
			[400, 510],
			[400, 0],
			[810, 300]
		] as const) {
			pins.limitFocus(parent, covered, () => ({ x, y }));
			expect(pin?.tabIndex).toBe(-1);
		}
		pins.limitFocus(parent, covered, () => ({ x: 400, y: 300 }));
		expect(pin?.tabIndex).toBe(0);
		pins.limitFocus(parent, { ...covered, left: 400 }, () => ({ x: 400, y: 300 }));
		expect(pin?.tabIndex).toBe(-1);
		expect(pins.pinOf('1')?.tabIndex).toBe(0);
	});
	it('turns an actionable place into a named icon button and updates its card', () => {
		const { pins, parent } = sheet();
		const marker = stop('hut', 12.8, {
			role: 'place',
			label: 'Hut',
			draggable: false,
			glyph: null
		});
		pins.show([marker]);
		let opened = '';
		const show = (name: string) =>
			pins.show([
				{
					...marker,
					action: {
						icon: 'hut',
						open: () => {
							opened = name;
						}
					}
				}
			]);
		show('old');
		const button = parent.querySelector('button');
		expect(button?.getAttribute('aria-label')).toBe('Hut');
		expect(button?.querySelector('img')?.getAttribute('src')).toBe('/map/icons/carto-hut.svg');
		show('new');
		button?.click();
		expect(opened).toBe('new');
		pins.show([{ ...marker, action: { navigates: true, open: () => undefined } }]);
		expect(button?.hasAttribute('aria-haspopup')).toBe(false);
	});
	it('draws a marker that can be moved as a button with its number on it', () => {
		const pin = pinElement(stop('2', 12.8), 'sketch');

		expect(pin.tagName).toBe('BUTTON');
		expect(pin.getAttribute('type')).toBe('button');
		expect(pin.className).toBe('sketch-pin sketch-pin-stop');
		expect(pin.getAttribute('aria-label')).toBe('Stop 2');
		expect(pin.textContent).toBe('2');
	});

	it('draws any other marker as a named picture', () => {
		const pin = pinElement(
			stop('start', 12.8, { role: 'start', glyph: null, draggable: false }),
			'x'
		);

		expect(pin.tagName).toBe('DIV');
		expect(pin.getAttribute('role')).toBe('img');
		expect(pin.className).toBe('x-pin x-pin-start');
		expect(pin.textContent).toBe('');
	});

	it('changes a pin’s class for its role, and leaves the classes an engine gave it', () => {
		const pin = pinElement(stop('1', 12.8), 'maplibre');
		pin.classList.add('maplibregl-marker');

		labelPin(pin, stop('1', 12.8, { role: 'start' }), 'maplibre');

		expect([...pin.classList].sort()).toEqual([
			'maplibre-pin',
			'maplibre-pin-start',
			'maplibregl-marker'
		]);
	});

	it('keeps a pin it shows already, and moves it where it stands', () => {
		const { pins, parent, calls } = sheet();
		pins.show([stop('1', 12.8), stop('2', 12.9)]);
		const [first] = parent.children;

		pins.show([stop('1', 12.85), stop('2', 12.9)]);

		expect(parent.children[0]).toBe(first);
		expect(calls).toEqual(['create 1', 'create 2', 'update 1']);
		expect((first as HTMLElement).dataset.at).toBe('12.85');
	});

	it('leaves the pin a pointer holds where it is, and relabels it', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8)]);
		pins.held = '1';

		pins.show([stop('1', 12.85, { label: 'Start' })]);

		const [pin] = parent.children as unknown as HTMLElement[];
		expect(pin?.dataset.at).toBe('12.8');
		expect(pin?.getAttribute('aria-label')).toBe('Start');
		expect(pins.markerOf('1')?.coordinate.longitude).toBe(12.85);
		pins.clear();
	});

	it('takes away the pins of markers gone, and puts new ones in their order', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8), stop('2', 12.9), stop('3', 13)]);
		const kept = pins.pinOf('3');

		pins.show([stop('1', 12.8), stop('4', 12.95), stop('3', 13)]);

		expect(labels(parent)).toEqual(['Stop 1', 'Stop 4', 'Stop 3']);
		expect(pins.pinOf('3')).toBe(kept);
		expect(pins.pinOf('2')).toBeNull();
		expect(pins.markers.map((marker) => marker.id)).toEqual(['1', '4', '3']);
	});

	it('puts pins handed over in a new order in that order', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8), stop('2', 12.9), stop('3', 13)]);

		pins.show([stop('3', 13), stop('1', 12.8), stop('2', 12.9)]);

		expect(labels(parent)).toEqual(['Stop 3', 'Stop 1', 'Stop 2']);
	});

	it('takes every pin away when cleared', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8)]);

		pins.clear();

		expect(parent.children).toHaveLength(0);
		expect(pins.markerOf('1')).toBeNull();
	});

	it('moves a pin by an arrow key, and keeps the key from the map under it', () => {
		const pin = pinElement(stop('1', 12.8), 'sketch');
		const moves: unknown[] = [];
		const heard: string[] = [];
		const map = document.createElement('div');
		map.append(pin);
		map.addEventListener('keydown', (event) => heard.push(event.key));
		moveOnKeys(pin, {
			isHandle: () => false,
			nudge: (by) => moves.push(by),
			step: (by, isLong) => moves.push([by, isLong])
		});

		const arrow = new KeyboardEvent('keydown', {
			key: 'ArrowRight',
			bubbles: true,
			cancelable: true
		});
		pin.dispatchEvent(arrow);
		pin.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true })
		);
		pin.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowUp', metaKey: true, bubbles: true })
		);
		pin.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

		expect(moves).toEqual([
			{ x: 10, y: 0 },
			{ x: 0, y: -50 }
		]);
		expect(arrow.defaultPrevented).toBe(true);
		expect(heard).toEqual(['ArrowUp', 'Enter']);
	});

	it('steps a handle along its line by an arrow key, a long step with Shift, while it is one', () => {
		const pin = pinElement(stop('1', 12.8, { role: 'handle' }), 'sketch');
		const moves: unknown[] = [];
		let isHandle = true;
		moveOnKeys(pin, {
			isHandle: () => isHandle,
			nudge: (by) => moves.push(by),
			step: (by, isLong) => moves.push([by, isLong])
		});
		const press = (key: string, shiftKey = false) => {
			const event = new KeyboardEvent('keydown', {
				key,
				shiftKey,
				bubbles: true,
				cancelable: true
			});
			pin.dispatchEvent(event);
			return event.defaultPrevented;
		};

		expect([press('ArrowRight'), press('ArrowDown', true), press('Home')]).toEqual([
			true,
			true,
			false
		]);
		isHandle = false;
		press('ArrowLeft');

		expect(moves).toEqual([[1, false], [-1, true], { x: -10, y: 0 }]);
	});

	it('puts the held pin back with Escape unless a field owns the key', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8)]);
		const pin = parent.firstElementChild as HTMLElement;
		pins.held = '1';
		pin.dataset.at = '13.5';
		const field = document.createElement('input');
		document.body.append(field);
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(pins.held).toBe('1');
		field.type = 'checkbox';
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		field.remove();
		expect(pins.held).toBeNull();
		expect(pin.dataset.at).toBe('12.8');
	});

	it('cancels a held pin on a new edit even if its marker is unchanged', () => {
		const { pins, parent } = sheet();
		const marker = stop('1', 12.8);
		const edit = {};
		pins.show([marker], edit);
		const down = pins.revision;
		const pin = parent.firstElementChild as HTMLElement;
		pins.held = '1';
		pin.dataset.at = '13.5';
		pins.show([marker], edit);
		expect(pins.held).toBe('1');
		expect(pins.revision).toBe(down);
		pins.show([marker], {});
		expect(pins.revision).not.toBe(down);
		expect(pins.held).toBeNull();
		expect(pin.dataset.at).toBe('12.8');
	});

	it('puts a pin let go back where its marker is, until the marker moves', () => {
		const { pins, parent } = sheet();
		pins.show([stop('1', 12.8)]);
		const pin = parent.firstElementChild as HTMLElement;
		pins.held = '1';
		pin.dataset.at = '13.5';

		pins.settle('1');
		expect(pin.dataset.at).toBe('13.5');
		pins.held = null;
		pins.settle('1');
		pins.settle('gone');

		expect(pin.dataset.at).toBe('12.8');
	});
});
