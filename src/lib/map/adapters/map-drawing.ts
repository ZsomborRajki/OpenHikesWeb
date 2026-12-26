// MapTrailDraftTracing.swift. A single pointer draws until a second
// arrives. Keep the ink local to the surface, and send one line at lift.
// The preview sits above stop pins so a stroke can begin on a stop.
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { MAX_DRAW_POINTS, type MapInteraction } from '../map-surface.ts';
import type { ScreenPoint } from '../line-hit.ts';
import './map-drawing.css';

const SVG = 'http://www.w3.org/2000/svg';
interface Surface {
	ground: (point: ScreenPoint) => Coordinate;
	press: (point: ScreenPoint) => void;
	move: (from: ScreenPoint, to: ScreenPoint, scale: number) => void;
	start?: () => void;
	wheel?: (delta: number) => void;
}
function separation(a: ScreenPoint, b: ScreenPoint) {
	return Math.hypot(a.x - b.x, a.y - b.y);
}
function pinch(points: Iterable<ScreenPoint>) {
	const [a, b] = points;
	if (!a || !b) return null;
	return {
		center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
		span: Math.max(1, separation(a, b))
	};
}
function midpoint(points: ScreenPoint[]) {
	const xs = points.map((p) => p.x),
		ys = points.map((p) => p.y);
	return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
function stop(event: Event) {
	event.stopPropagation();
	if (event.cancelable) event.preventDefault();
}

export class MapDrawing {
	readonly #host: HTMLElement;
	readonly #surface: Surface;
	readonly #ink = document.createElementNS(SVG, 'svg');
	readonly #line = document.createElementNS(SVG, 'polyline');
	readonly #fingers = new Map<number, ScreenPoint>();
	#points: ScreenPoint[] = [];
	#draw: MapInteraction['onDraw'];
	#listeners?: AbortController;
	constructor(host: HTMLElement, surface: Surface) {
		this.#host = host;
		this.#surface = surface;
		this.#ink.classList.add('map-drawing');
		this.#ink.setAttribute('aria-hidden', 'true');
		this.#ink.append(this.#line);
		for (const type of [
			'mousedown',
			'dblclick',
			'touchstart',
			'touchmove',
			'touchend',
			'contextmenu',
			'click'
		]) {
			this.#ink.addEventListener(type, stop, { passive: false });
		}
		this.#ink.addEventListener('pointerdown', (event) => this.#begin(event));
		this.#ink.addEventListener('pointermove', (event) => this.#move(event));
		this.#ink.addEventListener('pointerup', (event) => this.#end(event));
		for (const type of ['lostpointercapture', 'pointercancel'] as const) {
			this.#ink.addEventListener(type, (event) => {
				if (this.#fingers.delete(event.pointerId)) this.cancel();
			});
		}
		this.#ink.addEventListener('wheel', (event) => {
			this.cancel();
			surface.wheel?.(event.deltaY);
		});
	}

	listen(draw: MapInteraction['onDraw']) {
		if (draw === this.#draw) return;
		this.destroy();
		this.#draw = draw;
		if (!draw) return;
		this.#host.append(this.#ink);
		this.#listeners = new AbortController();
		const { signal } = this.#listeners;
		window.addEventListener(
			'blur',
			() => {
				this.#fingers.clear();
				this.cancel();
			},
			{ signal }
		);
		window.addEventListener('keydown', () => this.cancel(), { signal });
	}

	cancel() {
		this.#points = [];
		this.#line.removeAttribute('points');
	}

	destroy() {
		this.cancel();
		this.#fingers.clear();
		this.#listeners?.abort();
		this.#ink.remove();
	}

	#point(event: PointerEvent) {
		const box = this.#ink.getBoundingClientRect();
		return { x: event.clientX - box.left, y: event.clientY - box.top };
	}
	#begin(event: PointerEvent) {
		stop(event);
		if (event.button !== 0) return;
		this.#ink.setPointerCapture(event.pointerId);
		this.#surface.start?.();
		const point = this.#point(event);
		this.#fingers.set(event.pointerId, point);
		if (this.#fingers.size === 1 && event.isPrimary) this.#points = [point];
		else this.cancel();
	}

	#move(event: PointerEvent) {
		if (!this.#fingers.has(event.pointerId)) return;
		stop(event);
		const before = pinch(this.#fingers.values());
		const point = this.#point(event);
		this.#fingers.set(event.pointerId, point);
		const after = pinch(this.#fingers.values());
		if (before && after) this.#surface.move(before.center, after.center, after.span / before.span);
		else this.#extend(point);
	}

	#extend(point: ScreenPoint) {
		const last = this.#points.at(-1);
		// TrailStrokeRecognizer.slopPoints, then traceStepPoints.
		if (!last || separation(point, last) < (this.#points.length === 1 ? 10 : 3)) return;
		if (this.#points.length > MAX_DRAW_POINTS) return;
		this.#points.push(point);
		if (this.#points.length === 2) {
			const vertex = this.#ink.createSVGPoint();
			vertex.x = last.x;
			vertex.y = last.y;
			this.#line.points.appendItem(vertex);
		}
		const next = this.#ink.createSVGPoint();
		next.x = point.x;
		next.y = point.y;
		this.#line.points.appendItem(next);
	}

	#end(event: PointerEvent) {
		if (!this.#fingers.delete(event.pointerId)) return;
		stop(event);
		this.#extend(this.#point(event));
		const points = this.#points;
		this.cancel();
		const first = points[0];
		if (!first) return;
		if (points.length === 1) {
			// Only a tap belongs to the pin beneath the ink. A drag can start on it.
			const pin = document
				.elementsFromPoint(event.clientX, event.clientY)
				.find(
					(element) => this.#host.contains(element) && element.matches('.sketch-pin, .maplibre-pin')
				);
			if (pin instanceof HTMLElement) pin.click();
			else this.#surface.press(first);
			return;
		}
		const center = midpoint(points);
		const ground = this.#surface.ground;
		// MapTrailDraftTracing.traceReachPoints.
		const reach = distanceMeters(ground(center), ground({ ...center, x: center.x + 30 }));
		this.#draw?.(points.map(ground), reach);
	}
}
