//
// A map without a map: a hike drawn to scale on a blank sheet.
//
// It is what the browser tests run against, so no suite reaches the tile
// server and a pin is an element a test can find by its role and name. It
// zooms about the middle of the uncovered sheet. A shaded stretch
// is a path of its own, classed by its step of the scale, drawn in the
// step's token and meeting the next at a hard edge: the fades are the real
// map's. A dashed line, a way a route could take instead, what an edit cut
// off and the stretch it works on are classed too, which is how a suite
// tells them apart (`e2e/support/map.ts`).
//
// A screen that takes presses gets them here as on the real map: a click on
// the sheet, on a line or beside it, Enter on the focused sheet, which
// presses where a ring marks the spot as a click there would, and a stop
// dragged by a pointer or moved by the arrow keys, which keep it in sight,
// or a handle stepped along its line by them. A drag is this map's own until
// the pin is let go, and is reported as it starts and where it ends; the pin
// then stands where its marker does.
//

import {
	distanceMeters,
	LATITUDE_LIMIT,
	longitudeNear,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import { readRouteSquare } from '../routes/route-square.ts';
import { withBreathingRoom } from '../framing.ts';
import { linePointAt, type ScreenPoint } from '../line-hit.ts';
import { movedBy, nudged, nudgeFor, pressesMap, uncoveredMiddle } from '../map-keys.ts';
import {
	NO_INSETS,
	NO_INTERACTION,
	type Insets,
	type MapInteraction,
	type MapCamera,
	type MapArea,
	type MapLine,
	type MapMarker,
	type MapSurface,
	type RoutePress
} from '../map-surface.ts';
import { labelPin, MapPins, moveOnKeys, pinElement } from './map-pins.ts';
import { project, unproject, viewportShowing, type Viewport } from './sketch-projection.ts';
import './sketch-map-surface.css';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const NOTE = 'Sketch: the hike to scale, without the map.';
const HIGHLIGHT_LABEL = 'Position on the hike';
/** What the sheet is called once it takes presses, and so the focus. */
const SHEET_LABEL = 'Sketch map';
/** How far a pin has to travel under a pointer before it is dragged rather than pressed. */
const DRAG_THRESHOLD_PIXELS = 3;

const PATTERN_CLASSES: Readonly<Record<MapLine['pattern'], string>> = {
	solid: 'sketch-line-solid',
	longDashes: 'sketch-line-long-dashes',
	shortDashes: 'sketch-line-short-dashes'
};

/** A pin under a pointer: where it was, and where the pointer took hold of it. */
interface Drag {
	readonly id: string;
	readonly pointerId: number;
	readonly from: ScreenPoint;
	readonly grabbed: ScreenPoint;
	moved: boolean;
}

interface SketchSource {
	squares: SquareSource;
	inflate: Inflate;
}
// Only the explicit sketch build reads the test server's stand-in for a
// MapLibre hit. The production fallback still draws on a blank sheet.
class SketchRoutes {
	enabled = true;
	listener?: RoutePress;
	source: SketchSource;
	#asking?: AbortController;
	constructor(source: SketchSource) {
		this.source = source;
	}
	listen(listener: RoutePress) {
		this.listener = listener;
	}
	setEnabled(enabled: boolean) {
		this.enabled = enabled;
		this.#asking?.abort();
	}
	async press(at: Coordinate) {
		if (!this.enabled) return;
		this.#asking?.abort();
		this.#asking = new AbortController();
		const { signal } = this.#asking;
		const tile = {
			zoom: 11,
			x: Math.floor((at.longitude + 180) * 4),
			y: Math.floor((at.latitude + 90) * 4)
		};
		const answer = await this.source.squares.square('routes', tile, signal);
		if (answer.status !== 'found') return;
		const [way] = await readRouteSquare(answer.file, this.source.inflate).catch(() => []);
		if (way && !signal.aborted) this.listener?.(way.routes, at);
	}
}
export function createSketchSurface(
	container: HTMLElement,
	opening: Bounds,
	source?: SketchSource
): Promise<MapSurface> {
	return Promise.resolve(new SketchMapSurface(container, opening, source));
}

class SketchMapSurface implements MapSurface {
	readonly #sheet = element('div', 'sketch-map');
	readonly #drawing = document.createElementNS(SVG_NAMESPACE, 'svg');
	readonly #pinLayer = element('div', 'sketch-pins');
	readonly #dot = element('div', 'sketch-dot');
	/** Where Enter puts a stop, shown while the sheet has the focus. */
	readonly #crosshair = element('div', 'sketch-crosshair');
	readonly #resizes = new ResizeObserver(() => {
		this.#draw();
	});
	readonly #pins = new MapPins<HTMLElement>({
		create: (marker) => this.#createPin(marker),
		update: (pin, marker, isHeld) => {
			labelPin(pin, marker, 'sketch');
			if (!isHeld) {
				if (this.#drag?.id === marker.id) this.#drag = null;
				place(pin, marker.coordinate, this.#viewport());
			}
		},
		remove: (pin) => {
			if (this.#pins.held === null) this.#drag = null;
			pin.remove();
		},
		elementOf: (pin) => pin
	});
	#lines: readonly MapLine[] = [];
	#lineFrame = 0;
	#painted = 0;
	#highlight: Coordinate | null = null;
	#insets: Insets = NO_INSETS;
	#interaction: MapInteraction = NO_INTERACTION;
	#drag: Drag | null = null;
	#shown: Bounds;
	#zoom = 0;
	#report: ((camera: MapCamera) => void) | null = null;

	readonly routes?: SketchRoutes;
	constructor(container: HTMLElement, opening: Bounds, source?: SketchSource) {
		if (source) this.routes = new SketchRoutes(source);
		this.#shown = opening;
		this.#drawing.setAttribute('aria-hidden', 'true');
		this.#dot.setAttribute('role', 'img');
		this.#dot.setAttribute('aria-label', HIGHLIGHT_LABEL);
		this.#dot.hidden = true;
		this.#crosshair.setAttribute('aria-hidden', 'true');
		const note = element('p', 'sketch-note');
		note.textContent = NOTE;
		this.#sheet.append(this.#drawing, this.#pinLayer, this.#dot, this.#crosshair, note);
		this.#sheet.addEventListener('click', (event) => {
			this.#press(event);
		});
		this.#sheet.addEventListener('keydown', (event) => {
			this.#pressByKey(event);
		});
		container.append(this.#sheet);
		this.#resizes.observe(this.#sheet);
		this.#sheet.addEventListener('pointerdown', (event) => {
			if (
				event.button !== 0 ||
				!event.isPrimary ||
				(event.target instanceof Element && event.target.closest('.sketch-pin'))
			)
				return;
			this.#sheet.setPointerCapture(event.pointerId);
			this.#pan = {
				id: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				viewport: this.#viewport()
			};
			this.#panned = false;
		});
		this.#sheet.addEventListener('pointermove', (event) => {
			if (this.#pan?.id !== event.pointerId) return;
			const { x, y, viewport } = this.#pan;
			const by = { x: x - event.clientX, y: y - event.clientY };
			if (!this.#panned && Math.hypot(by.x, by.y) < DRAG_THRESHOLD_PIXELS) return;
			if (!this.#panned) this.#area?.(undefined);
			this.#panned = true;
			this.#move(viewport, by);
		});
		this.#sheet.addEventListener('lostpointercapture', (event) => {
			if (this.#pan?.id !== event.pointerId) return;
			this.#pan = null;
			this.#settle();
		});
	}

	#pan: { id: number; x: number; y: number; viewport: Viewport } | null = null;
	#panned = false;
	#moved: Viewport | null = null;
	#area: ((area: MapArea | undefined) => void) | null = null;
	observeArea(report: (area: MapArea | undefined) => void): () => void {
		this.#area = report;
		this.#settle();
		return () => {
			this.#area = null;
		};
	}
	#settle(): void {
		if (this.#pan !== null || this.#area === null) return;
		const viewport = this.#viewport();
		const { top, left, right, bottom } = this.#insets;
		const nw = unproject({ x: left, y: top }, viewport);
		const se = unproject(
			{ x: this.#sheet.clientWidth - right, y: this.#sheet.clientHeight - bottom },
			viewport
		);
		this.#area({
			center: viewport.center,
			bounds: { north: nw.latitude, west: nw.longitude, south: se.latitude, east: se.longitude }
		});
	}
	#move(viewport: Viewport, by: ScreenPoint): void {
		const { latitude, longitude } = unproject(movedBy(viewport.origin, by), viewport);
		const center = {
			latitude: Math.max(-LATITUDE_LIMIT, Math.min(LATITUDE_LIMIT, latitude)),
			longitude: longitudeNear(longitude, 0)
		};
		this.#moved = {
			...viewport,
			center,
			longitudeScale: Math.cos((center.latitude * Math.PI) / 180)
		};
		this.#zoom = 0;
		this.#draw();
	}

	saveView(): () => void {
		const moved = this.#moved;
		const shown = this.#shown;
		const zoom = this.#zoom;
		return () => {
			this.#moved = moved;
			this.#shown = shown;
			this.#zoom = zoom;
			this.#draw();
		};
	}

	zoomBy(step: 1 | -1): void {
		const scale = this.#viewport().degreesOfLatitudePerPixel;
		if (step === 1 ? scale < 0.000002 : scale > 0.1) return;
		this.#zoom += step;
		this.#draw();
	}

	observeCamera(report: (camera: MapCamera) => void): () => void {
		this.#report = report;
		this.#reportCamera(this.#viewport());
		return () => {
			this.#report = null;
		};
	}

	#reportCamera(viewport: Viewport): void {
		const { center, degreesOfLatitudePerPixel } = viewport;
		this.#report?.({
			metersPerPixel: distanceMeters(center, {
				...center,
				latitude: center.latitude + degreesOfLatitudePerPixel
			}),
			project: (at) => project(at, viewport)
		});
	}

	setLines(lines: readonly MapLine[]): void {
		this.#lines = lines;
		this.#drawLines(this.#viewport());
	}

	setMarkers(markers: readonly MapMarker[], dragOrigin?: object): void {
		this.#pins.show(markers, dragOrigin);
		this.#limitFocus(this.#viewport());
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
		this.#zoom = 0;
		this.#moved = null;
		this.#shown = withBreathingRoom(bounds);
		this.#draw();
	}

	setInteraction(interaction: MapInteraction): void {
		this.#interaction = interaction;
		// Focusable, and so named, only while Enter on it does something.
		const takesPresses = interaction.onMapPress !== null || interaction.onLinePress !== null;
		this.#sheet.classList.toggle('sketch-map-pressable', takesPresses);
		for (const [name, value] of [
			['tabindex', '0'],
			['role', 'region'],
			['aria-label', SHEET_LABEL]
		] as const) {
			if (takesPresses) this.#sheet.setAttribute(name, value);
			else this.#sheet.removeAttribute(name);
		}
	}

	destroy(): void {
		this.routes?.setEnabled(false);
		this.#resizes.disconnect();
		cancelAnimationFrame(this.#lineFrame);
		this.#sheet.remove();
	}

	#viewport(): Viewport {
		const size = { width: this.#sheet.clientWidth, height: this.#sheet.clientHeight };
		const framed = viewportShowing(this.#shown, size, this.#insets);
		const viewport = this.#moved === null ? framed : { ...this.#moved, origin: framed.origin };
		return {
			...viewport,
			degreesOfLatitudePerPixel: viewport.degreesOfLatitudePerPixel / 2 ** this.#zoom
		};
	}

	#draw(): void {
		const viewport = this.#viewport();
		this.#reportCamera(viewport);
		this.#settle();
		this.#drawLines(viewport);
		for (const marker of this.#pins.markers) {
			const pin = this.#pins.pinOf(marker.id);
			if (pin !== null && marker.id !== this.#drag?.id) place(pin, marker.coordinate, viewport);
		}
		this.#limitFocus(viewport);
		this.#drawHighlight(viewport);
		placeAt(this.#crosshair, this.#uncoveredMiddle());
	}

	/**
	 * Every way a route could take instead first, and what an edit cut off,
	 * under every route; the stretch an edit works on over them all.
	 */
	#limitFocus(viewport: Viewport): void {
		this.#pins.limitFocus(this.#sheet, this.#insets, (marker) =>
			project(marker.coordinate, viewport)
		);
	}
	#drawLines(viewport: Viewport): void {
		cancelAnimationFrame(this.#lineFrame);
		// Large libraries carry thousands of SVG paths. Paint them in groups,
		// dropping any groups still queued for an obsolete viewport.
		if (this.#lines.length > 100 && this.#lines.every((line) => line.role === 'route')) {
			this.#drawing.replaceChildren();
			this.#painted = 0;
			const routes = this.#lines;
			let start = 0;
			const paint = () => {
				const group = routes.slice(start, start + 40);
				this.#drawing.append(...group.flatMap((line) => routePaths(line, viewport)));
				start += group.length;
				this.#painted = start;
				if (start < routes.length) this.#lineFrame = requestAnimationFrame(paint);
			};
			this.#lineFrame = requestAnimationFrame(paint);
			return;
		}
		this.#painted = this.#lines.length;
		const plain = (role: 'alternative' | 'removed' | 'picked') =>
			this.#lines
				.filter((line) => line.role === role)
				.map((line) => path(pathData(line.pieces, viewport), `sketch-${role}`));
		const routes = this.#lines.filter((line) => line.role === 'route');
		this.#drawing.replaceChildren(
			...plain('alternative'),
			...plain('removed'),
			...routes.flatMap((line) => routePaths(line, viewport)),
			...plain('picked')
		);
	}

	#drawHighlight(viewport: Viewport): void {
		this.#dot.hidden = this.#highlight === null;
		if (this.#highlight !== null) place(this.#dot, this.#highlight, viewport);
	}

	#createPin(marker: MapMarker): HTMLElement {
		const pin = pinElement(marker, 'sketch');
		place(pin, marker.coordinate, this.#viewport());
		if (marker.draggable) {
			moveOnKeys(pin, {
				isHandle: () => this.#pins.markerOf(marker.id)?.role === 'handle',
				nudge: (by) => {
					this.#nudge(marker.id, by);
				},
				step: (by, isLong) => {
					this.#interaction.onMarkerStep?.(marker.id, by, isLong);
				}
			});
			pin.addEventListener('pointerdown', (event) => {
				this.#grab(marker.id, pin, event);
			});
			pin.addEventListener('pointermove', (event) => {
				this.#follow(pin, event);
			});
			pin.addEventListener('pointerup', (event) => {
				this.#letGo(pin, event);
			});
			pin.addEventListener('pointercancel', () => {
				this.#putBack(pin);
			});
		}
		this.#pinLayer.append(pin);
		return pin;
	}

	/** A click on the sheet. Never one that ends a drag on a pin. */
	#press(event: MouseEvent): void {
		if (this.#panned) return;
		if (event.target instanceof Element && event.target.closest('.sketch-pin') !== null) return;
		const bounds = this.#sheet.getBoundingClientRect();
		this.#pressAt({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
	}

	/** Enter or Space on the sheet itself: a press in the middle of what is uncovered. */
	#pressByKey(event: KeyboardEvent): void {
		if (event.target !== this.#sheet) return;
		const by = nudgeFor(event.key, true);
		if (by) {
			event.preventDefault();
			this.#move(this.#viewport(), by);
			return;
		}
		if (this.#interaction.onMapPress === null && this.#interaction.onLinePress === null) return;
		if (!pressesMap(event.key)) return;
		event.preventDefault();
		this.#pressAt(this.#uncoveredMiddle());
	}

	/** A press at `point` on the sheet, by a click or a key alike: on a line, or on bare ground. */
	#pressAt(point: ScreenPoint): void {
		const { onMapPress, onLinePress } = this.#interaction;
		const viewport = this.#viewport();
		const onLine =
			onLinePress === null
				? null
				: linePointAt(this.#lines.slice(0, this.#painted), point, (coordinate) =>
						project(coordinate, viewport)
					);
		const pressedAt = unproject(point, viewport);
		if (onLine !== null) onLinePress?.(onLine, pressedAt);
		else if (onMapPress) onMapPress(pressedAt);
		else if (onLinePress) void this.routes?.press(pressedAt);
	}

	#uncoveredMiddle(): ScreenPoint {
		return uncoveredMiddle(this.#sheet.clientWidth, this.#sheet.clientHeight, this.#insets);
	}

	#nudge(id: string, by: ScreenPoint): void {
		const marker = this.#pins.markerOf(id);
		if (marker === null) return;
		const viewport = this.#viewport();
		const from = project(marker.coordinate, viewport);
		const size = { width: this.#sheet.clientWidth, height: this.#sheet.clientHeight };
		const to = nudged(from, by, size, this.#insets);
		if (to.x === from.x && to.y === from.y) return;
		this.#interaction.onMarkerMove?.(id, unproject(to, viewport));
	}

	#grab(id: string, pin: HTMLElement, event: PointerEvent): void {
		const marker = this.#pins.markerOf(id);
		if (marker === null || event.button !== 0) return;
		pin.setPointerCapture(event.pointerId);
		this.#drag = {
			id,
			pointerId: event.pointerId,
			from: project(marker.coordinate, this.#viewport()),
			grabbed: { x: event.clientX, y: event.clientY },
			moved: false
		};
		this.#pins.held = id;
	}

	#follow(pin: HTMLElement, event: PointerEvent): void {
		const drag = this.#drag;
		if (drag?.pointerId !== event.pointerId) return;
		const by = { x: event.clientX - drag.grabbed.x, y: event.clientY - drag.grabbed.y };
		if (!drag.moved && Math.hypot(by.x, by.y) >= DRAG_THRESHOLD_PIXELS) {
			drag.moved = true;
			this.#interaction.onMarkerTake?.(drag.id);
		}
		if (drag.moved) placeAt(pin, movedBy(drag.from, by));
	}

	/** A pin let go: where it was dropped, reported, and then where its marker is, which follows the drop or does not. */
	#letGo(pin: HTMLElement, event: PointerEvent): void {
		const drag = this.#drag;
		if (drag?.pointerId !== event.pointerId) return;
		if (!drag.moved) {
			this.#putBack(pin);
			return;
		}
		this.#drag = null;
		this.#pins.held = null;
		const by = { x: event.clientX - drag.grabbed.x, y: event.clientY - drag.grabbed.y };
		this.#interaction.onMarkerMove?.(drag.id, unproject(movedBy(drag.from, by), this.#viewport()));
		this.#pins.settle(drag.id);
	}

	/** The pin where its marker is, until the marker says otherwise. */
	#putBack(pin: HTMLElement): void {
		const id = this.#drag?.id;
		this.#drag = null;
		this.#pins.held = null;
		const marker = id === undefined ? null : this.#pins.markerOf(id);
		if (marker !== null) place(pin, marker.coordinate, this.#viewport());
	}
}

/** A route's casing, its stroke in its pattern, and the stretches drawn over it. */
function routePaths(line: MapLine, viewport: Viewport): SVGPathElement[] {
	const outline = pathData(line.pieces, viewport);
	const shaded = line.stretches.length > 0;
	const stroke = path(outline, `sketch-line ${PATTERN_CLASSES[line.pattern]}`);
	if (line.emphasized) stroke.style.stroke = 'var(--map-emphasis)';
	else if (line.color !== null) stroke.style.stroke = line.color;
	const stretches = line.stretches.map(({ shade, coordinates }) =>
		path(pathData([coordinates], viewport), `sketch-stretch sketch-shade-${shade}`)
	);
	const casing = path(outline, shaded ? 'sketch-casing sketch-casing-shaded' : 'sketch-casing');
	return [casing, stroke, ...stretches];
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
					return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}${piece.length === 1 ? 'h0' : ''}`;
				})
				.join(' ')
		)
		.join(' ');
}

function place(target: HTMLElement, coordinate: Coordinate, viewport: Viewport): void {
	placeAt(target, project(coordinate, viewport));
}

function placeAt(target: HTMLElement, { x, y }: ScreenPoint): void {
	target.style.left = `${x.toFixed(1)}px`;
	target.style.top = `${y.toFixed(1)}px`;
}
