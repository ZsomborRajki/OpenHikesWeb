import type { MapLine } from '../map-surface.ts';
import { SVG_NAMESPACE, path, routePaths } from './sketch-paths.ts';
import { pathData, type Point, type Viewport } from './sketch-projection.ts';

// Adding a group of overlapping SVG paths can repaint all earlier groups.
// For large plain collections keep their pixels instead. Each hike still
// has its own casing and stroke, and hits use the exact same painted prefix.
export class SketchLines {
	readonly #svg = document.createElementNS(SVG_NAMESPACE, 'svg');
	readonly #canvas = document.createElement('canvas');
	readonly #sheet: HTMLElement;
	#frame = 0;
	#lost = false;
	#viewport: Viewport | undefined;
	#lines: readonly MapLine[] = [];
	#painted = 0;

	constructor(sheet: HTMLElement) {
		this.#sheet = sheet;
		this.#svg.setAttribute('aria-hidden', 'true');
		this.#canvas.setAttribute('aria-hidden', 'true');
		this.#canvas.addEventListener('contextlost', () => this.#changeContext(true));
		this.#canvas.addEventListener('contextrestored', () => this.#changeContext(false));
		sheet.append(this.#svg);
	}

	#changeContext(lost: boolean) {
		this.#lost = lost;
		if (this.#viewport) this.draw(this.#lines, this.#viewport);
	}

	get visible() {
		// Loss can precede its event. Never hit a line on a blank canvas.
		if (this.usesCanvas && !available(this.#canvas.getContext('2d'))) return [];
		return this.#lines.slice(0, this.#painted);
	}

	get usesCanvas() {
		return this.#canvas.parentNode !== null;
	}

	#releaseCanvas() {
		this.#canvas.remove();
		this.#canvas.width = 0;
	}

	destroy() {
		this.#viewport = undefined;
		cancelAnimationFrame(this.#frame);
		this.#releaseCanvas();
		this.#svg.remove();
	}

	draw(lines: readonly MapLine[], viewport: Viewport) {
		cancelAnimationFrame(this.#frame);
		this.#lines = lines;
		this.#viewport = undefined;
		if (lines.length > 100 && lines.every((line) => line.role === 'route')) {
			this.#painted = 0;
			this.#svg.replaceChildren();
			if (lines.every(plainRoute)) this.#viewport = viewport;
			const stroke =
				this.#viewport && !this.#lost && canvasStroke(this.#canvas, this.#sheet, viewport);
			if (stroke) this.#svg.before(this.#canvas);
			else this.#releaseCanvas();
			const paint = () => {
				const group = lines.slice(this.#painted, this.#painted + 40);
				if (stroke) group.forEach(stroke);
				else this.#svg.append(...group.flatMap((line) => routePaths(line, viewport)));
				this.#painted += group.length;
				if (this.#painted < lines.length) this.#frame = requestAnimationFrame(paint);
			};
			this.#frame = requestAnimationFrame(paint);
			return;
		}
		this.#releaseCanvas();
		this.#painted = lines.length;
		// Alternatives and cuts underneath, the stretch being edited on top.
		const plain = (role: 'alternative' | 'removed' | 'picked') =>
			lines
				.filter((line) => line.role === role)
				.map((line) => path(pathData(line.pieces, viewport), `sketch-${role}`));
		const routes = lines.filter((line) => line.role === 'route');
		this.#svg.replaceChildren(
			...plain('alternative'),
			...plain('removed'),
			...routes.flatMap((line) => routePaths(line, viewport)),
			...plain('picked')
		);
	}
}

function plainRoute(line: MapLine) {
	return line.pattern === 'solid' && line.stretches.length === 0;
}

function available(context: CanvasRenderingContext2D | null): context is CanvasRenderingContext2D {
	// Older canvas implementations may expose only the loss event.
	return !!context && !(context as Partial<CanvasRenderingContext2D>).isContextLost?.();
}

function canvasStroke(canvas: HTMLCanvasElement, sheet: HTMLElement, viewport: Viewport) {
	const { clientWidth: width, clientHeight: height } = sheet;
	if (!width || !height) return null;
	// Bound the backing store even on high-density screens and large windows.
	const scale = Math.min(
		window.devicePixelRatio,
		2,
		4096 / Math.max(width, height),
		Math.sqrt(4000000 / (width * height))
	);
	canvas.width = Math.ceil(width * scale);
	canvas.height = Math.ceil(height * scale);
	const context = canvas.getContext('2d');
	if (!available(context)) return null;
	context.scale(canvas.width / width, canvas.height / height);
	context.lineJoin = context.lineCap = 'round';
	const style = getComputedStyle(sheet);
	const token = (name: string) => style.getPropertyValue(name).trim();
	const casing = token('--route-casing-color');
	const border = parseFloat(token('--route-casing-width'));
	const color = token('--route-color');
	const emphasis = token('--map-emphasis');
	const weight = parseFloat(token('--route-width'));
	return (line: MapLine) => {
		const dots: Point[] = [];
		const outline = new Path2D(pathData(line.pieces, viewport, dots));
		const layer = (tint: string, width: number) => {
			context.strokeStyle = tint;
			context.lineWidth = width;
			context.stroke(outline);
			if (!dots.length) return;
			context.fillStyle = tint;
			for (const { x, y } of dots) {
				context.beginPath();
				context.arc(x, y, width / 2, 0, 2 * Math.PI);
				context.fill();
			}
		};
		layer(casing, border);
		layer(line.emphasized ? emphasis : (line.color ?? color), weight);
	};
}
