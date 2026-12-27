// Version 2 wraps a complete version 1 stop list. One field per leg:
// empty for an ordinary leg, otherwise a kind and a polyline of the
// interior points only. One optional place coordinate per stop recovers
// names beside the path without putting text into the link. A checksum
// catches a link cut short even at a valid coordinate boundary.
import { MAX_DRAW_POINTS } from '#lib/map/map-surface.ts';
import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';
import {
	COORDINATE_FACTOR,
	encodeCoordinates,
	decodeCoordinates,
	fromLinkDigits,
	toLinkDigits
} from '#lib/hikes/polyline.ts';
import {
	draftFragment,
	readDraftFragment,
	MAXIMUM_STOPS,
	type DraftLinkProblem
} from './draft-link.ts';
import { draftOf, stopAt, type TrailDraft } from './trail-draft.ts';
import { drawnLeg, type TrailLeg } from './trail-leg.ts';

const KINDS = ['path', 'loose', 'unchecked', 'unavailable'] as const;
// At most 14 characters per point, plus flags and separators.
export const MAX_INTERIOR = MAX_DRAW_POINTS - 2;
const MAX_LENGTH = 14 * (MAX_INTERIOR + 2 * MAXIMUM_STOPS) + 3 * MAXIMUM_STOPS + 32;
export function fits(draft: TrailDraft) {
	return (
		draft.stops.length <= MAXIMUM_STOPS &&
		draft.legs.reduce((n, leg) => n + (leg.drawing ? leg.coordinates.length - 2 : 0), 0) <=
			MAX_INTERIOR
	);
}
function checksum(text: string) {
	let value = 2166136261;
	for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
	return (value >>> 0).toString(36);
}
function packed(points: readonly Coordinate[]) {
	return toLinkDigits(encodeCoordinates(points, COORDINATE_FACTOR));
}
function unpack(digits: string, limit: number) {
	const polyline = fromLinkDigits(digits);
	if (polyline === null) return null;
	const line = decodeCoordinates(polyline, limit, COORDINATE_FACTOR);
	return line?.every((p) => isCoordinate(p.latitude, p.longitude)) && packed(line) === digits
		? line
		: null;
}

export function drawingFragment(draft: TrailDraft) {
	const stops = draftFragment(draft);
	if (!draft.legs.some((l) => l.drawing) && !draft.stops.some((s) => s.placeAt)) return stops;
	const ways = draft.legs.map((l) =>
		l.drawing ? String(KINDS.indexOf(l.drawing)) + packed(l.coordinates.slice(1, -1)) : ''
	);
	const places = draft.stops.map((s) => (s.placeAt ? packed([s.placeAt]) : ''));
	const text = ['2', stops, ...ways, ...places].join('.');
	return text + '.' + checksum(text);
}

function decodeLegs(legs: readonly TrailLeg[], fields: string[]) {
	const result: TrailLeg[] = [];
	let left = MAX_INTERIOR;
	for (const leg of legs) {
		const field = fields.shift();
		if (!field) {
			result.push(leg);
			continue;
		}
		const kind = KINDS[Number(field[0])];
		const points = unpack(field.slice(1), left);
		if (!kind || !points) return null;
		left -= points.length;
		result.push(drawnLeg(leg, kind, [leg.ends.start, ...points, leg.ends.end]));
	}
	return result;
}

function extended(draft: TrailDraft, fields: string[]) {
	if (fields.length !== draft.legs.length + draft.stops.length) return null;
	const legs = decodeLegs(draft.legs, fields);
	if (!legs) return null;
	const stops = [];
	for (const stop of draft.stops) {
		const field = fields.shift();
		if (!field) {
			stops.push(stop);
			continue;
		}
		const [placeAt] = unpack(field, 1) ?? [];
		if (!placeAt) return null;
		stops.push({ ...stop, placeAt });
	}
	return { ...draft, legs, stops };
}

type Read = { ok: true; draft: TrailDraft } | { ok: false; problem: DraftLinkProblem };
const malformed: Read = { ok: false, problem: 'malformed' };
export function readDrawing(fragment: string, newId: () => string): Read {
	let text: string;
	try {
		text = decodeURIComponent(fragment.replace(/^#/, ''));
	} catch {
		return malformed;
	}
	const modern = text.startsWith('2.');
	if (modern && text.length > MAX_LENGTH) return malformed;
	const fields = modern ? text.split('.').slice(1) : [];
	const stops = modern ? fields.splice(0, 3).join('.') : fragment;
	const read = readDraftFragment(stops);
	if (!read.ok) return read;
	const draft = draftOf(
		read.link.stops.map((p) => stopAt(newId(), p)),
		read.link
	);
	if (!modern) return { ok: true, draft };
	if (fields.pop() !== checksum(text.slice(0, text.lastIndexOf('.')))) return malformed;
	const loaded = extended(draft, fields);
	return loaded && drawingFragment(loaded) === text ? { ok: true, draft: loaded } : malformed;
}
