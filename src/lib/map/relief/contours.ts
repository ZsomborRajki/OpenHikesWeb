// ReliefContours.swift. Marching squares joins crossings by the sample
// edge they share, never by rounding floating-point positions. Extending
// the walk past the tile lets tiny loops be discarded on both sides.
import { METERS_PER_FOOT } from '#lib/general/units.ts';
import { RELIEF_TILE_SIZE, type ReliefGrid } from '#lib/tiles/relief-grid.ts';

export interface Point {
	readonly x: number;
	readonly y: number;
}

export interface Contour {
	readonly height: number;
	readonly index: boolean;
	readonly closed: boolean;
	readonly points: Point[];
}

const SHORTEST_LOOP = 10;
const OVERLAP = SHORTEST_LOOP / 2;
// Bound the crossing graph even for a corrupt DEM oscillating between
// the extremes of an Int16 on every post. Leave the shading intact.
const MAX_CROSSINGS = 160000;

function interval(zoom: number, feet: boolean): [number, number] {
	if (feet) return [[400, 200, 80][zoom - 12] ?? 40, 5];
	if (zoom === 12) return [100, 5];
	if (zoom === 13) return [50, 4];
	if (zoom === 14) return [20, 5];
	return [10, 5];
}

interface Crossing extends Point {
	readonly neighbors: Crossing[];
	visited: boolean;
}
type Graph = Map<number, Crossing>;

function join(a: Crossing, b: Crossing): void {
	a.neighbors.push(b);
	b.neighbors.push(a);
}

function cross(grid: ReliefGrid, graph: Graph, at: number, height: number): void {
	const { heights, width, side, margin } = grid;
	const nw = Number(heights[at]);
	const ne = Number(heights[at + 1]);
	const sw = Number(heights[at + width]);
	const se = Number(heights[at + width + 1]);
	const edges: Crossing[] = [];
	function edge(start: number, across: boolean, a: number, b: number) {
		if (a >= height === b >= height) return;
		const id = 2 * start + (across ? 0 : 1);
		let place = graph.get(id);
		if (!place) {
			const fraction = (height - a) / (b - a);
			const scale = RELIEF_TILE_SIZE / side;
			place = {
				x: ((start % width) + 0.5 - margin + (across ? fraction : 0)) * scale,
				y: (Math.floor(start / width) + 0.5 - margin + (across ? 0 : fraction)) * scale,
				neighbors: [],
				visited: false
			};
			graph.set(id, place);
		}
		edges.push(place);
	}
	edge(at, true, nw, ne);
	edge(at + 1, false, ne, se);
	edge(at + width, true, sw, se);
	edge(at, false, nw, sw);
	const [a, b, c, d] = edges;
	if (!a || !b) return;
	if (!c || !d) {
		join(a, b);
		return;
	}
	// A saddle. Keep the two corners on the same side as the center connected.
	if ((nw + ne + sw + se) / 4 >= height !== nw >= height) {
		join(a, d);
		join(b, c);
	} else {
		join(a, b);
		join(c, d);
	}
}

function runs(graph: Graph, height: number, index: boolean): Contour[] {
	const lines: Contour[] = [];
	// From each open end first. Anything left over is a loop.
	for (const closed of [false, true]) {
		for (const start of graph.values()) {
			if (start.visited || (!closed && start.neighbors.length !== 1)) continue;
			const points: Point[] = [];
			let next: Crossing | undefined = start;
			while (next) {
				next.visited = true;
				points.push({ x: next.x, y: next.y });
				next = next.neighbors.find((neighbor) => !neighbor.visited);
			}
			if (closed && points.length < SHORTEST_LOOP) continue;
			lines.push({ height, index, closed, points });
		}
	}
	return lines;
}

export function contours(grid: ReliefGrid, feet: boolean): Contour[] {
	const { tile, heights, width, margin, side } = grid;
	if (tile.zoom < 12) return [];
	const [every, indexEvery] = interval(tile.zoom, feet);
	const step = every * (feet ? METERS_PER_FOOT : 1);
	const graphs = new Map<number, Graph>();
	const low = margin - 1 - OVERLAP;
	const high = margin + side + OVERLAP;
	let count = 0;
	for (let row = low; row < high; row++) {
		for (let col = low; col < high; col++) {
			const at = row * width + col;
			const a = Number(heights[at]);
			const b = Number(heights[at + 1]);
			const c = Number(heights[at + width]);
			const d = Number(heights[at + width + 1]);
			// A NaN corner makes both limits NaN and skips the cell.
			const first = Math.floor(Math.min(a, b, c, d) / step) + 1;
			const last = Math.floor(Math.max(a, b, c, d) / step);
			for (let level = first; level <= last; level++) {
				const graph = graphs.get(level) ?? new Map<number, Crossing>();
				const before = graph.size;
				cross(grid, graph, at, level * step);
				count += graph.size - before;
				if (count > MAX_CROSSINGS) return [];
				graphs.set(level, graph);
			}
		}
	}
	return [...graphs].flatMap(([level, graph]) =>
		runs(graph, level * every, level % indexEvery === 0)
	);
}
