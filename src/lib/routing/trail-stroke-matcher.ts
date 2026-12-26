// TrailStrokeMatcher.swift. At each sample keep the likeliest walk to
// each way, with a pointer to the walk that got there. A nearest-edge
// match alone would take the first few meters of every side trail.
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { candidates, transition } from './stroke-transition.ts';
import { DUPLICATE_METERS, withoutDuplicates } from './trail-leg-router.ts';
import type { TrailRoutingIndex } from './trail-routing-index.ts';
import { StrokeLine, type TrailStroke } from './trail-stroke.ts';

export interface TracePiece {
	readonly matched: boolean;
	readonly coordinates: readonly Coordinate[];
}

type Candidate = ReturnType<typeof candidates>[number];
interface Step {
	readonly score: number;
	readonly candidate: Candidate;
	readonly walk: Coordinate[];
	readonly previous: Step | null;
}
interface Ground {
	readonly index: TrailRoutingIndex;
	readonly reach: number;
	readonly samples: Coordinate[];
	readonly spots: Candidate[][];
	readonly pause: () => Promise<void> | undefined;
}

function emission(c: Candidate, reach: number) {
	return -((c.off * c.weight) ** 2) / (2 * (reach / 2) ** 2);
}
function advance({ index, reach }: Ground, drawn: number, previous: Step[], candidate: Candidate) {
	let best: Step | null = null;
	for (const step of previous) {
		const walk = transition(index, step.candidate, candidate, drawn, reach);
		if (!walk) continue;
		const score = step.score - Math.abs(walk.distance - drawn) / reach + emission(candidate, reach);
		if (!best || score > best.score)
			best = { score, candidate, walk: walk.coordinates, previous: step };
	}
	return best;
}
async function bestRun(ground: Ground, start: number) {
	const { samples, spots, reach } = ground;
	let steps: Step[] = (spots[start] ?? []).map((candidate) => ({
		candidate,
		score: emission(candidate, reach),
		walk: [candidate.coordinate],
		previous: null
	}));
	let end = start;
	while (steps.length) {
		const a = samples[end],
			b = samples[end + 1];
		if (!a || !b) break;
		const turn = ground.pause();
		if (turn) await turn;
		const drawn = distanceMeters(a, b);
		const next: Step[] = [];
		for (const candidate of spots[end + 1] ?? []) {
			const step = advance(ground, drawn, steps, candidate);
			if (step) next.push(step);
		}
		if (!next.length) break;
		steps = next;
		end++;
	}
	const walks: Coordinate[][] = [];
	let cursor: Step | null = steps.sort((a, b) => b.score - a.score)[0] ?? null;
	while (cursor) {
		walks.push(cursor.walk);
		cursor = cursor.previous;
	}
	return { end, path: withoutSpurs(withoutDuplicates(walks.reverse().flat()), reach) };
}

// A reversal shorter than a finger's width is a wobble. A longer one
// can be a deliberate visit to the end of a path.
export function withoutSpurs(points: Coordinate[], reach: number) {
	let turn = 1;
	while (turn + 1 < points.length) {
		let steps = 0,
			arm = 0;
		while (arm <= reach) {
			const a = points[turn - steps - 1],
				b = points[turn + steps + 1],
				c = points[turn - steps];
			if (!a || !b || !c || distanceMeters(a, b) > DUPLICATE_METERS) break;
			arm += distanceMeters(a, c);
			steps++;
		}
		if (steps && arm <= reach) {
			points.splice(turn - steps + 1, 2 * steps);
			turn = Math.max(1, turn - steps);
		} else turn++;
	}
	return points;
}

export async function matchStroke(
	stroke: TrailStroke,
	index: TrailRoutingIndex,
	pause: Ground['pause']
) {
	const { reach } = stroke;
	const line = new StrokeLine(stroke.coordinates);
	const samples = line.samples(reach);
	const spots = samples.map((p) => candidates(index, p, reach));
	const ground = { index, reach, samples, spots, pause };
	const pieces: TracePiece[] = [];
	let previous = -1;
	function closeLoose(next: number, joint?: Coordinate) {
		const last = pieces.at(-1)?.coordinates.at(-1);
		const from = line.length * (Math.max(0, previous) / (samples.length - 1));
		const to = line.length * (Math.min(next, samples.length - 1) / (samples.length - 1));
		const path = line.stretch(from, to);
		// Adjacent runs can still have an unwalkable gap between them.
		const inside = path.slice(last ? 1 : 0, joint ? -1 : undefined);
		const coordinates = withoutDuplicates([
			...(last ? [last] : []),
			...inside,
			...(joint ? [joint] : [])
		]);
		if (coordinates.length > 1) pieces.push({ matched: false, coordinates });
	}
	let start = 0;
	while (start < samples.length) {
		const { end, path } = await bestRun(ground, start);
		if (path.length < 2) {
			start++;
			continue;
		}
		if (start > 0) closeLoose(start, path[0]);
		pieces.push({ matched: true, coordinates: path });
		previous = end;
		start = end + 1;
	}
	if (previous < samples.length - 1) closeLoose(samples.length);
	return pieces;
}
