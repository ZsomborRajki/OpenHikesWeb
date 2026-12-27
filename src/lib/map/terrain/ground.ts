import { interpolate, longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import {
	PRESS_REACH_PIXELS,
	SAME_DISTANCE_PIXELS,
	isBetter,
	type Hit,
	type ScreenPoint
} from '../line-hit.ts';
import type { MapArea, MapLine } from '../map-surface.ts';

type Unproject = (point: ScreenPoint) => Coordinate;

// A valley can extend beyond all four corners. Include the exact
// exposed center, the edges and interior, keeping longitudes unwrapped.
export function exposedArea(
	middle: ScreenPoint,
	topLeft: ScreenPoint,
	bottomRight: ScreenPoint,
	unproject: Unproject
): MapArea {
	const center = unproject(middle);
	const bounds = {
		north: center.latitude,
		south: center.latitude,
		east: center.longitude,
		west: center.longitude
	};
	for (let i = 0; i <= 4; i++)
		for (let j = 0; j <= 4; j++) {
			const p = unproject({
				x: topLeft.x + ((bottomRight.x - topLeft.x) * i) / 4,
				y: topLeft.y + ((bottomRight.y - topLeft.y) * j) / 4
			});
			bounds.north = Math.max(bounds.north, p.latitude);
			bounds.south = Math.min(bounds.south, p.latitude);
			bounds.east = Math.max(bounds.east, p.longitude);
			bounds.west = Math.min(bounds.west, p.longitude);
		}
	return { center, bounds };
}

// Use the nearer sample on each axis at a ridge silhouette. This local
// projection only finds candidates. A separate ray checks visibility.
function patch(press: ScreenPoint, unproject: Unproject) {
	const at = unproject(press);
	const north = (p: Coordinate) => p.latitude - at.latitude;
	const east = (p: Coordinate) => longitudeNear(p.longitude, at.longitude) - at.longitude;
	function axis(x: number, y: number) {
		const a = unproject({ x: press.x + x, y: press.y + y });
		const b = unproject({ x: press.x - x, y: press.y - y });
		return Math.hypot(east(a), north(a)) <= Math.hypot(east(b), north(b))
			? ([east(a), north(a)] as const)
			: ([-east(b), -north(b)] as const);
	}
	const [rx, ry] = axis(4, 0),
		[dx, dy] = axis(0, 4);
	const det = rx * dy - ry * dx;
	if (!det) return;
	function offset(lng: number, lat: number) {
		const x = lng - at.longitude,
			y = lat - at.latitude;
		return { x: (4 * (dy * x - dx * y)) / det, y: (4 * (rx * y - ry * x)) / det };
	}
	function local(point: Coordinate) {
		return offset(longitudeNear(point.longitude, at.longitude), point.latitude);
	}
	return { at, offset, local };
}
type Patch = NonNullable<ReturnType<typeof patch>>;

interface Candidate {
	line: MapLine;
	rank: number;
	pieceIndex: number;
	segmentIndex: number;
	fraction: number;
}
interface Probe extends ScreenPoint {
	distance: number;
	candidate?: Candidate;
}

// A narrow valley can be visible through a gap between two ridges. Probe
// the whole hit circle at less than half the width of the painted line.
// The cost of the raycasts depends on the control's size, not the route.
function probesAt(press: ScreenPoint, unproject: Unproject, surface: Patch, radius: number) {
	const probes: Probe[] = [];
	const extent = Math.floor(radius / 2) * 2;
	for (let y = -extent; y <= extent; y += 2)
		for (let x = -extent; x <= extent; x += 2) {
			if ((!x && !y) || x * x + y * y > radius * radius) continue;
			const p = surface.local(unproject({ x: press.x + x, y: press.y + y }));
			probes.push({ ...p, distance: Infinity });
		}
	return probes;
}

function searchBounds(probes: Probe[]) {
	const xs = probes.map((p) => p.x),
		ys = probes.map((p) => p.y);
	const reach = PRESS_REACH_PIXELS;
	return {
		probes,
		left: Math.min(...xs) - reach,
		right: Math.max(...xs) + reach,
		top: Math.min(...ys) - reach,
		bottom: Math.max(...ys) + reach
	};
}

function consider(probe: Probe, a: ScreenPoint, b: ScreenPoint, candidate: Candidate) {
	const dx = b.x - a.x,
		dy = b.y - a.y;
	const length = dx * dx + dy * dy;
	const dot = (probe.x - a.x) * dx + (probe.y - a.y) * dy;
	const fraction = length ? Math.min(1, Math.max(0, dot / length)) : 0;
	const distance = (a.x + fraction * dx - probe.x) ** 2 + (a.y + fraction * dy - probe.y) ** 2;
	if (distance > probe.distance) return;
	if (distance === probe.distance && probe.candidate && candidate.rank <= probe.candidate.rank)
		return;
	probe.distance = distance;
	const best = probe.candidate ?? { ...candidate };
	best.line = candidate.line;
	best.pieceIndex = candidate.pieceIndex;
	best.segmentIndex = candidate.segmentIndex;
	best.rank = candidate.rank;
	best.fraction = fraction;
	probe.candidate = best;
}

// Reject distant segments before checking individual samples. Never
// raycast per vertex, even on a long recording.
function scan(candidate: Candidate, surface: Patch, area: ReturnType<typeof searchBounds>) {
	const piece = candidate.line.pieces[candidate.pieceIndex];
	if (!piece) return;
	let longitude = surface.at.longitude;
	let last: ScreenPoint | undefined;
	for (let index = 0; index < piece.length; index++) {
		const point = piece[index];
		if (!point) continue;
		// Shift the whole piece. Wrapping endpoints independently would put
		// a segment from 179° to -179° straight through Greenwich.
		longitude = longitudeNear(point.longitude, longitude);
		const end = surface.offset(longitude, point.latitude);
		const start = last ?? end;
		last = end;
		if (
			Math.max(start.x, end.x) < area.left ||
			Math.min(start.x, end.x) > area.right ||
			Math.max(start.y, end.y) < area.top ||
			Math.min(start.y, end.y) > area.bottom
		)
			continue;
		candidate.segmentIndex = Math.max(0, index - 1);
		for (const probe of area.probes) consider(probe, start, end, candidate);
	}
}

function pointOf({ line, pieceIndex, segmentIndex, fraction }: Candidate) {
	const piece = line.pieces[pieceIndex];
	const from = piece?.[segmentIndex];
	if (!from) return;
	const coordinate = interpolate(from, piece[segmentIndex + 1] ?? from, fraction);
	return { lineId: line.id, coordinate, pieceIndex, segmentIndex };
}

export function groundHit(
	lines: readonly MapLine[],
	press: ScreenPoint,
	unproject: Unproject,
	project: (p: Coordinate) => ScreenPoint
) {
	const surface = patch(press, unproject);
	if (!surface) return null;
	const center = [{ x: 0, y: 0, distance: Infinity }];
	gather(lines, surface, center);
	const direct = nearestVisible(center, surface, press, unproject, project);
	if (direct && direct.distance <= SAME_DISTANCE_PIXELS) return direct.point;
	const reach = Math.min(
		PRESS_REACH_PIXELS,
		Math.ceil((direct?.distance ?? PRESS_REACH_PIXELS) + 2)
	);
	const probes = probesAt(press, unproject, surface, reach);
	gather(lines, surface, probes);
	const adjacent = nearestVisible(probes, surface, press, unproject, project);
	return adjacent && (!direct || isBetter(adjacent, direct))
		? adjacent.point
		: (direct?.point ?? null);
}

function gather(lines: readonly MapLine[], surface: Patch, probes: Probe[]) {
	const area = searchBounds(probes);
	for (const [order, line] of lines.entries()) {
		if (!line.pressable) continue;
		const rank = (line.role === 'route' ? lines.length : 0) + order;
		for (let pieceIndex = 0; pieceIndex < line.pieces.length; pieceIndex++) {
			scan({ line, rank, pieceIndex, segmentIndex: 0, fraction: 0 }, surface, area);
		}
	}
}
function nearestVisible(
	probes: Probe[],
	surface: Patch,
	press: ScreenPoint,
	unproject: Unproject,
	project: (p: Coordinate) => ScreenPoint
) {
	let best: Hit | null = null;
	for (const { candidate } of probes) {
		if (!candidate) continue;
		const point = pointOf(candidate);
		if (!point) continue;
		const target = point.coordinate;
		const screen = project({
			...target,
			longitude: longitudeNear(target.longitude, surface.at.longitude)
		});
		const distance = Math.hypot(screen.x - press.x, screen.y - press.y);
		if (distance > PRESS_REACH_PIXELS) continue;
		const visible = surface.local(unproject(screen));
		const expected = surface.local(target);
		if (Math.hypot(visible.x - expected.x, visible.y - expected.y) > 2) continue;
		const hit = { point, distance, rank: candidate.rank };
		if (!best || isBetter(hit, best)) best = hit;
	}
	return best;
}
