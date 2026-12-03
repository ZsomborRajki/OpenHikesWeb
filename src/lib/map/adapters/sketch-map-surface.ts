//
// A map without a map: a hike drawn to scale on a blank sheet.
//
// It is what the browser tests run against, so no suite reaches the tile
// server and a pin is an element a test can find by its role and name. It
// does not pan or zoom; the camera goes where it is framed. A shaded stretch
// is a path of its own, classed by its step of the scale, drawn in the
// step's token and meeting the next at a hard edge: the fades are the real
// map's.
//

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import { withBreathingRoom } from '../framing.ts';
import {
	NO_INSETS,
	type Insets,
	type MapLine,
	type MapMarker,
	type MapSurface
} from '../map-surface.ts';
import { project, viewportShowing, type Viewport } from './sketch-projection.ts';
import './sketch-map-surface.css';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const NOTE = 'Sketch: the hike to scale, without the map.';
const HIGHLIGHT_LABEL = 'Position on the hike';

export function createSketchSurface(container: HTMLElement, opening: Bounds): Promise<MapSurface> {
	return Promise.resolve(new SketchMapSurface(container, opening));
}

class SketchMapSurface implements MapSurface {
	readonly #sheet = element('div', 'sketch-map');
	readonly #drawing = document.createElementNS(SVG_NAMESPACE, 'svg');
	readonly #pins = element('div', 'sketch-pins');
	readonly #dot = element('div', 'sketch-dot');
	readonly #resizes = new ResizeObserver(() => {
		this.#draw();
	});
	#lines: readonly MapLine[] = [];
	#markers: readonly MapMarker[] = [];
	#highlight: Coordinate | null = null;
	#insets: Insets = NO_INSETS;
	#shown: Bounds;

	constructor(container: HTMLElement, opening: Bounds) {
		this.#shown = opening;
		this.#drawing.setAttribute('aria-hidden', 'true');
		this.#dot.setAttribute('role', 'img');
		this.#dot.setAttribute('aria-label', HIGHLIGHT_LABEL);
		this.#dot.hidden = true;
		const note = element('p', 'sketch-note');
		note.textContent = NOTE;
		this.#sheet.append(this.#drawing, this.#pins, this.#dot, note);
		container.append(this.#sheet);
		this.#resizes.observe(this.#sheet);
	}

	setLines(lines: readonly MapLine[]): void {
		this.#lines = lines;
		this.#drawLines(this.#viewport());
	}

	setMarkers(markers: readonly MapMarker[]): void {
		this.#markers = markers;
		this.#drawMarkers(this.#viewport());
	}

	setHighlight(coordinate: Coordinate | null): void {
		this.#highlight = coordinate;
		this.#drawHighlight(this.#viewport());
	}

	setInsets(insets: Insets): void {
		this.#insets = insets;
		this.#draw();
	}

	frame(bounds: Bounds): void {
		this.#shown = withBreathingRoom(bounds);
		this.#draw();
	}

	destroy(): void {
		this.#resizes.disconnect();
		this.#sheet.remove();
	}

	#viewport(): Viewport {
		const size = { width: this.#sheet.clientWidth, height: this.#sheet.clientHeight };
		return viewportShowing(this.#shown, size, this.#insets);
	}

	#draw(): void {
		const viewport = this.#viewport();
		this.#drawLines(viewport);
		this.#drawMarkers(viewport);
		this.#drawHighlight(viewport);
	}

	#drawLines(viewport: Viewport): void {
		this.#drawing.replaceChildren(
			...this.#lines.flatMap((line) => {
				const outline = pathData(line.pieces, viewport);
				const shaded = line.stretches.length > 0;
				const stroke = path(outline, 'sketch-line');
				stroke.style.stroke = line.color;
				const stretches = line.stretches.map(({ shade, coordinates }) =>
					path(pathData([coordinates], viewport), `sketch-stretch sketch-shade-${shade}`)
				);
				const casing = path(
					outline,
					shaded ? 'sketch-casing sketch-casing-shaded' : 'sketch-casing'
				);
				return [casing, stroke, ...stretches];
			})
		);
	}

	#drawMarkers(viewport: Viewport): void {
		this.#pins.replaceChildren(
			...this.#markers.map((marker) => {
				const pin = element('div', `sketch-pin sketch-pin-${marker.role}`);
				pin.setAttribute('role', 'img');
				pin.setAttribute('aria-label', marker.label);
				place(pin, marker.coordinate, viewport);
				return pin;
			})
		);
	}

	#drawHighlight(viewport: Viewport): void {
		this.#dot.hidden = this.#highlight === null;
		if (this.#highlight !== null) place(this.#dot, this.#highlight, viewport);
	}
}

function element<Name extends keyof HTMLElementTagNameMap>(
	name: Name,
	className: string
): HTMLElementTagNameMap[Name] {
	const created = document.createElement(name);
	created.className = className;
	return created;
}

function path(data: string, className: string): SVGPathElement {
	const created = document.createElementNS(SVG_NAMESPACE, 'path');
	created.setAttribute('d', data);
	created.setAttribute('class', className);
	return created;
}

function pathData(pieces: MapLine['pieces'], viewport: Viewport): string {
	return pieces
		.map((piece) =>
			piece
				.map((coordinate, index) => {
					const { x, y } = project(coordinate, viewport);
					return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
				})
				.join(' ')
		)
		.join(' ');
}

function place(target: HTMLElement, coordinate: Coordinate, viewport: Viewport): void {
	const { x, y } = project(coordinate, viewport);
	target.style.left = `${x.toFixed(1)}px`;
	target.style.top = `${y.toFixed(1)}px`;
}
