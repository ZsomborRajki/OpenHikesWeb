// The terrain worker hands MapLibre the bitmap directly. Drawing a margin
// of the shade image as well as the tile lets the canvas interpolate from
// the very same samples as its neighbor, even above the native zoom.
import { RELIEF_TILE_SIZE, type ReliefGrid } from '#lib/tiles/relief-grid.ts';
import { contourFigure } from '../relief/contour-figure.ts';
import { contours, type Contour } from '../relief/contours.ts';
import { contourStyle, reliefPixels } from '../style/relief.ts';

const PIXEL_RATIO = 2;

function canvas(side: number) {
	const target = new OffscreenCanvas(side, side);
	const context = target.getContext('2d');
	if (!context) throw new Error('No canvas to draw relief on.');
	return context;
}

function drawContours(
	context: OffscreenCanvasRenderingContext2D,
	lines: Contour[],
	index: boolean
): void {
	context.beginPath();
	for (const line of lines) {
		if (line.index !== index) continue;
		for (const [i, point] of line.points.entries()) {
			if (i === 0) context.moveTo(point.x, point.y);
			else context.lineTo(point.x, point.y);
		}
		if (line.closed) context.closePath();
	}
	context.stroke();
}

export function reliefImage(grid: ReliefGrid, dark: boolean, feet: boolean): Promise<ImageBitmap> {
	const { width, margin, side, tile } = grid;
	const shade = canvas(width);
	shade.putImageData(new ImageData(reliefPixels(grid, dark), width), 0, 0);
	const context = canvas(RELIEF_TILE_SIZE * PIXEL_RATIO);
	context.scale(PIXEL_RATIO, PIXEL_RATIO);
	const scale = RELIEF_TILE_SIZE / side;
	context.drawImage(shade.canvas, -margin * scale, -margin * scale, width * scale, width * scale);
	const style = contourStyle(tile.zoom, dark);
	const lines = contours(grid, feet);
	context.lineJoin = 'round';
	context.lineCap = 'round';
	context.strokeStyle = style.line;
	for (const index of [false, true]) {
		const { width, alpha } = index ? style.index : style.plain;
		context.globalAlpha = alpha;
		context.lineWidth = width;
		drawContours(context, lines, index);
	}
	const label = contourFigure(tile, lines);
	if (label) {
		context.translate(label.x, label.y);
		context.rotate(label.angle);
		context.font = String(style.size) + 'px sans-serif';
		context.textBaseline = 'middle';
		context.textAlign = 'center';
		context.globalAlpha = 0.9;
		context.strokeStyle = style.halo;
		context.lineWidth = 2 * style.haloWidth;
		context.strokeText(label.text, 0, 0);
		context.globalAlpha = 1;
		context.fillStyle = style.ink;
		context.fillText(label.text, 0, 0);
	}
	// WebKit's transferToImageBitmap can leave straight RGB in a WebGL
	// texture. MapLibre expects premultiplied alpha, even on faint highlights.
	return createImageBitmap(context.canvas, { premultiplyAlpha: 'premultiply' });
}
