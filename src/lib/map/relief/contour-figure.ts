// VectorTileContourFigures.swift. One figure at most on alternate tiles.
// Aim for the same scattered mark on every draw so panning cannot move it.
import { RELIEF_TILE_SIZE } from '#lib/tiles/relief-grid.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import type { Contour, Point } from './contours.ts';

interface Figure extends Point {
	readonly angle: number;
	readonly text: string;
}

function mark({ zoom, x, y }: SquareTile): Point {
	let bits = (BigInt(zoom) << 58n) | (BigInt(x) << 29n) | BigInt(y);
	bits = BigInt.asUintN(64, (bits ^ (bits >> 30n)) * 0xbf58476d1ce4e5b9n);
	bits = BigInt.asUintN(64, (bits ^ (bits >> 27n)) * 0x94d049bb133111ebn);
	bits ^= bits >> 31n;
	const position = (word: bigint) =>
		RELIEF_TILE_SIZE * (0.25 + (0.5 * Number(word & 0xffffffn)) / 2 ** 24);
	return { x: position(bits), y: position(bits >> 24n) };
}

// Reserve room for the whole number, both along the contour and inside
// the image. Keep the text upright and avoid sharp bends under a figure.
function figure(text: string, a: Point, b: Point, fraction: number): Figure | undefined {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const x = a.x + fraction * dx;
	const y = a.y + fraction * dy;
	const room = 3 * text.length + 3;
	if (Math.min(x, y, RELIEF_TILE_SIZE - x, RELIEF_TILE_SIZE - y) < room) return;
	const angle = Math.atan2(dy, dx);
	return {
		x,
		y,
		text,
		angle: Math.abs(angle) > Math.PI / 2 ? angle - Math.sign(angle) * Math.PI : angle
	};
}

function nearest(line: Contour, target: Point) {
	const { points, height } = line;
	const text = String(height);
	let distance = 128;
	let best: Figure | undefined;
	let before = 0;
	let chosen = 0;
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1];
		const b = points[i];
		if (!a || !b) continue;
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const length = Math.hypot(dx, dy);
		if (length === 0) continue;
		const dot = (target.x - a.x) * dx + (target.y - a.y) * dy;
		const fraction = Math.min(1, Math.max(0, dot / (length * length)));
		const away = Math.hypot(a.x + fraction * dx - target.x, a.y + fraction * dy - target.y);
		if (away < distance) {
			const candidate = figure(text, a, b, fraction);
			if (candidate) {
				distance = away;
				best = candidate;
				chosen = before + fraction * length;
			}
		}
		before += length;
	}
	if (!best || (!line.closed && Math.min(chosen, before - chosen) < text.length * 3)) return;
	return { figure: best, cost: distance - (line.index ? 32 : 0) };
}

export function contourFigure(tile: SquareTile, lines: Contour[]): Figure | undefined {
	if (tile.zoom < 13 || (tile.x + tile.y) % 2 !== 0) return;
	const target = mark(tile);
	let best: ReturnType<typeof nearest>;
	for (const line of lines) {
		if (!line.index && tile.zoom < 16) continue;
		const candidate = nearest(line, target);
		if (candidate && (!best || candidate.cost < best.cost)) best = candidate;
	}
	return best?.figure;
}
