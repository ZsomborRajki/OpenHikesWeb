// TrailTracePlan.swift and TrailDraft+Tracing.swift. Cut a matched walk
// at named places and at most every 8 km. An unmatched stretch has the
// app's stops too, but keeps its original bends between them on the web.
import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { REACHES } from '#lib/places/place-search.ts';
import { SNAP_RADIUS_METERS } from '#lib/routing/trail-leg-router.ts';
import { StrokeLine, looseCuts, type TrailStroke } from '#lib/routing/trail-stroke.ts';
import { rebuilt, stopAt, type TrailDraft, type TrailStop } from './trail-draft.ts';
import { namedStop } from './stop-places.ts';
import { drawnLeg, type Drawing } from './trail-leg.ts';
import type { Trace } from './trail-stroke-tracer.ts';

interface Cut {
	readonly meters: number;
	readonly place?: Trace['passed'][number]['place'];
}
interface Way {
	coordinates: Coordinate[];
	drawing: Drawing;
	place?: Cut['place'];
}

function ends(draft: TrailDraft, { coordinates, reach }: TrailStroke) {
	const first = coordinates[0],
		last = coordinates.at(-1);
	const start = draft.stops[0],
		end = draft.stops.at(-1);
	const near = (a?: Coordinate, b?: Coordinate) => !!a && !!b && distanceMeters(a, b) <= reach;
	const from = !draft.startIsOpen && near(first, end) ? end : undefined;
	const destination = draft.stops.length === 1 && !from && near(last, end) ? end : undefined;
	// TrailDraft.fewestReachesInADrawnLoop
	const round = pathLengthMeters(coordinates) >= 6 * reach;
	const closes =
		draft.stops.length > 1
			? near(last, start) && (!draft.returnsToStart || !!from)
			: round && (start ? !!from && near(last, start) : near(first, last));
	return { from, destination, closes };
}

function placeCuts(passed: Trace['passed'], total: number) {
	// TrailTracePlan.minimumPlaceGapMeters and maximumPlaceStops.
	const gap = Math.max(200, total / 11);
	const kept: Cut[] = [];
	for (const { place, meters, off } of passed) {
		if (!place.name || off === null || off > REACHES[0]) continue;
		const last = kept.at(-1);
		if (
			meters - (last?.meters ?? 0) < gap ||
			meters > total - gap ||
			last?.place?.name === place.name
		)
			continue;
		kept.push({ place, meters });
	}
	return kept;
}

function loopCuts(cuts: Cut[], total: number, count: number) {
	if (cuts.length >= count) return cuts;
	if (!cuts.length)
		return Array.from({ length: count }, (_, i): Cut => ({
			meters: (total * (i + 1)) / (count + 1)
		}));
	// At most two extra stops, so with one named place only the
	// midpoint of the longer half remains to be added.
	const at = Number(cuts[0]?.meters);
	if (at >= total / 2) cuts.unshift({ meters: at / 2 });
	else cuts.push({ meters: (at + total) / 2 });
	return cuts;
}

function matchedWays(line: StrokeLine, offset: number, cuts: Cut[]) {
	const ways: Way[] = [];
	let from = 0;
	for (const cut of [...cuts, { meters: offset + line.length }] as Cut[]) {
		const end = cut.meters === offset + line.length ? line.length : cut.meters - offset;
		if (end <= 0 || end > line.length) continue;
		const count = Math.ceil((end - from) / 8000);
		const step = (end - from) / count;
		for (let i = 1; i <= count; i++) {
			const to = i === count ? end : from + i * step;
			const coordinates = line.stretch(from + (i - 1) * step, to);
			ways.push({ coordinates, drawing: 'path', place: i === count ? cut.place : undefined });
		}
		from = end;
	}
	return ways;
}

function traceWays(trace: Trace, reach: number, extra: number) {
	const lines = trace.pieces.map((p) => new StrokeLine(p.coordinates));
	const total = lines.reduce((sum, line) => sum + line.length, 0);
	const cuts = loopCuts(placeCuts(trace.passed, total), total, extra);
	const ways: Way[] = [];
	let offset = 0;
	for (const [i, line] of lines.entries()) {
		if (trace.pieces[i]?.matched) {
			ways.push(...matchedWays(line, offset, cuts));
		} else {
			let from = 0;
			for (const to of looseCuts(line.points, reach).slice(1)) {
				ways.push({
					coordinates: line.points.slice(from, to + 1),
					drawing: trace.incomplete ? 'unavailable' : 'loose'
				});
				from = to;
			}
		}
		offset += line.length;
	}
	return ways;
}

function connect(way: Way, pin: Coordinate, start: boolean) {
	const joint = way.coordinates.at(start ? 0 : -1);
	if (!joint) return;
	const distance = distanceMeters(pin, joint);
	if (distance === 0) return;
	if (way.drawing === 'path' && distance > SNAP_RADIUS_METERS) way.drawing = 'unchecked';
	if (start) way.coordinates.unshift(pin);
	else way.coordinates.push(pin);
}

function stop(id: string, at: Coordinate, place?: Cut['place']): TrailStop {
	const base = stopAt(id, at);
	if (!place) return base;
	return {
		...namedStop(base, {
			...at,
			name: place.name,
			...(place.fallback ? { fallback: place.fallback } : {}),
			symbol: place.kind.symbol
		}),
		placeAt: { latitude: place.latitude, longitude: place.longitude }
	};
}

function additions(ways: Way[], last: Way, omitLast: boolean, newId: () => string) {
	const points: TrailStop[] = [];
	for (const way of ways) {
		const end = way.coordinates.at(-1);
		if (end && (way !== last || !omitLast)) points.push(stop(newId(), end, way.place));
	}
	return points;
}

function joined(
	draft: TrailDraft,
	ways: Way[],
	join: ReturnType<typeof ends>,
	newId: () => string
) {
	const { from, destination, closes } = join;
	const first = ways[0],
		last = ways.at(-1);
	if (!first || !last) return null;
	const start = first.coordinates[0];
	if (!start) return null;
	const points = from ? [] : [stopAt(newId(), start)];
	if (from) connect(first, from, true);
	const loopStart = draft.stops[0] ?? points[0];
	const loop = closes && draft.stops.length + points.length + ways.length - 1 >= 3;
	if (loop && loopStart) connect(last, loopStart, false);
	if (destination) connect(last, destination, false);
	points.push(...additions(ways, last, loop || !!destination, newId));
	return { points, loop };
}

// TrailDraft.standing(_:inPlaceOf:). A match can add or remove any
// number of bends. Only the two ends are still the same stops.
function keepEnds(points: TrailStop[], held: readonly TrailStop[], stroke: TrailStroke) {
	for (const i of [0, -1]) {
		const end = stroke.coordinates.at(i);
		const point = points.at(i);
		if (!end || !point || distanceMeters(point, end) > stroke.reach) continue;
		const old = held.find((p) => p.latitude === end.latitude && p.longitude === end.longitude);
		if (!old || points.some((p) => p.id === old.id)) continue;
		points[i === 0 ? 0 : points.length - 1] =
			distanceMeters(point, old) === 0 ? old : { ...point, id: old.id };
	}
}

export function placeTrace(
	draft: TrailDraft,
	stroke: TrailStroke,
	trace: Trace,
	newId: () => string,
	held: readonly TrailStop[] = []
) {
	const join = ends(draft, stroke);
	const { from, destination, closes } = join;
	const before = draft.stops.length;
	const extra = closes ? 3 - before - (from ? 0 : 1) : 0;
	const ways = traceWays(trace, stroke.reach, extra);
	const plan = joined(draft, ways, join, newId);
	if (!plan) return draft;
	const { points, loop } = plan;
	keepEnds(points, held, stroke);
	const prepend = draft.startIsOpen || !!destination;
	const stops = prepend ? [...points, ...draft.stops] : [...draft.stops, ...points];
	const placed = rebuilt({
		...draft,
		stops,
		startIsOpen: false,
		returnsToStart: loop || draft.returnsToStart
	});
	const offset = prepend ? 0 : before - (from ? 1 : 0);
	const legs = placed.legs.map((leg, i) => {
		const way = ways[i - offset];
		return way ? drawnLeg(leg, way.drawing, way.coordinates) : leg;
	});
	return { ...placed, legs };
}
