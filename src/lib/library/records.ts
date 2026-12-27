// Version one stored a LibraryHike by id. Version two separates its list
// fields from its detail. A new field needs a migration: an older reader
// must never silently discard it on the next save.
import { recordArray } from './record-array.ts';
import { COLORS } from '#lib/trails/curated-trail-facts.ts';
import * as z from 'zod/mini';
import { trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
import { routePieceRanges, type PieceRange } from '#lib/hikes/route.ts';
import { isLinkId } from '#lib/hikes/share-document.ts';
import { DIFFICULTIES, SURFACES } from '#lib/routing/trail-categories.ts';
import { outing } from './activity/outing.ts';
import type { LibraryHike, Summary } from './hike-library.ts';

const text = z.string().check(z.refine((value) => trimmedAsTheAppTrims(value).length > 0));
const count = z.number().check(z.nonnegative());
const fraction = count.check(z.lte(1));
const coordinates = {
	latitude: z.number().check(z.gte(-90), z.lte(90)),
	longitude: z.number().check(z.gte(-180), z.lte(180))
};
const position = { ...coordinates, startsSegment: z.optional(z.boolean()) };
const point = z.strictObject({
	...position,
	inferred: z.optional(z.boolean()),
	elevation: z.optional(z.number()),
	seconds: z.optional(z.number())
});
const credit = z.nullable(z.string());
const facts = z.strictObject({
	waymark: z.nullable(z.strictObject({ color: z.nullable(z.enum(COLORS)), reference: credit })),
	network: credit,
	origin: credit,
	destination: credit,
	via: credit,
	maintainer: credit,
	website: credit,
	shape: z.nullable(z.enum(['loop', 'pointToPoint']))
});
const source = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('file'), name: text, track: z.int().check(z.nonnegative()) }),
	z.strictObject({ kind: z.literal('link'), linkId: z.string().check(z.refine(isLinkId)) }),
	z.strictObject({
		kind: z.literal('trail'),
		relationId: z.int().check(z.positive()),
		facts: z.optional(facts)
	}),
	z.strictObject({ kind: z.literal('maker') })
]);
const figures = z.strictObject({
	distanceMeters: z.nullable(count),
	ascentMeters: z.nullable(count),
	descentMeters: z.nullable(count),
	highestMeters: z.nullable(z.number()),
	lowestMeters: z.nullable(z.number()),
	durationSeconds: z.nullable(count),
	movingSeconds: z.nullable(count),
	estimatedSeconds: z.nullable(count)
});
function breakdown(categories: readonly string[]) {
	return z.nullable(
		z.strictObject({
			shares: recordArray(
				z.strictObject({ category: z.enum(categories), meters: count, fraction })
			),
			totalMeters: count,
			// breakdownOf sums rounded shares. A fully surveyed route may exceed one by a few ulps.
			surveyedFraction: count.check(z.lte(1 + Number.EPSILON * categories.length))
		})
	);
}
const analysis = z.strictObject({
	surface: breakdown(SURFACES),
	surfaceRuns: recordArray(z.strictObject({ category: z.enum(SURFACES), end: count })).check(
		z.refine((runs) => runs.every((run, i) => run.end >= (runs[i - 1]?.end ?? 0)))
	),
	difficulty: breakdown(DIFFICULTIES),
	difficultyRuns: recordArray(
		z.strictObject({
			category: z.enum(DIFFICULTIES.filter((value) => value !== 'unknown' && value !== 'unmapped')),
			coordinates: recordArray(z.object(coordinates)),
			meters: z.strictObject({ start: count, end: count })
		})
	)
});
const header = {
	id: text,
	source,
	title: text,
	date: z.iso.date(),
	kind: z.enum(['walk', 'trail']),
	tint: z.string().check(z.regex(/^#[0-9A-Fa-f]{6}$/)),
	figures
};
const body = {
	route: recordArray(point).check(z.minLength(2)),
	startsAt: z.nullable(z.number()),
	analysis: z.nullable(analysis),
	recorded: z.boolean(),
	sharedBy: z.nullable(text),
	notes: z.nullable(z.string()),
	places: recordArray(
		z.strictObject({ ...coordinates, name: text, kind: text, note: z.nullable(z.string()) })
	)
};
const original = z.optional(
	z.strictObject({
		route: body.route,
		startsAt: body.startsAt,
		analysis: body.analysis,
		recorded: body.recorded,
		figures,
		kind: header.kind
	})
);
const hikeSchema = z.strictObject({ ...header, ...body, original });
const limit = 96;
const summarySchema = z.strictObject({
	...header,
	address: z.uuidv4(),
	outing: z.nullable(
		z.strictObject({
			start: z.number().check(z.refine((value) => Number.isFinite(new Date(value).getTime()))),
			moving: count,
			distance: count,
			climb: z.nullable(count),
			highest: z.nullable(z.number())
		})
	),
	notes: body.notes,
	placeNames: z.array(text),
	revision: text,
	outline: z.array(z.strictObject(position)).check(z.minLength(2), z.maxLength(limit))
});
const detailSchema = z.strictObject({ id: text, revision: text, ...body, original });
type Detail = Omit<LibraryHike, Exclude<keyof Summary, 'notes'>> & Pick<Summary, 'id' | 'revision'>;
export interface Records {
	summary: Summary;
	detail: Detail;
}

// Earlier drafts only kept totals by surface. They cannot say where
// each surface began. Leave the chart empty there until the next analysis.
export function withSurfaceRuns(row: unknown): unknown {
	if (!row || typeof row !== 'object' || !('analysis' in row)) return row;
	const { analysis } = row;
	if (!analysis || typeof analysis !== 'object' || 'surfaceRuns' in analysis) return row;
	return { ...row, analysis: { ...analysis, surfaceRuns: [] } };
}

export function validHike(value: unknown): value is LibraryHike {
	return hikeSchema.safeParse(value).success;
}

export function validSummary(value: unknown): value is Summary {
	return summarySchema.safeParse(value).success;
}

function samplePieces(pieces: readonly PieceRange[], count: number): PieceRange[] {
	return Array.from({ length: count }, (_, i) => {
		const index = Math.round((i * (pieces.length - 1)) / Math.max(1, count - 1));
		const piece = pieces[index];
		if (!piece) throw new Error('unreadable');
		return piece;
	});
}

// Reserve the ends of each drawable piece. Use the remaining slots for
// isolated fixes first, then sample the interiors of the drawable pieces.
function outlineOf(route: LibraryHike['route'], keepIsolated = true): Summary['outline'] {
	const pieces = routePieceRanges(route);
	const lines = pieces.filter(({ start, end }) => end - start >= 2);
	const count = Math.min(limit / 2, lines.length);
	if (!count)
		return route
			.slice(0, limit)
			.map(({ latitude, longitude }) => ({ latitude, longitude, startsSegment: true }));

	const capacity = limit - 2 * count;
	const isolated = keepIsolated ? pieces.filter(({ start, end }) => end - start === 1) : [];
	const fixes = samplePieces(isolated, Math.min(capacity, isolated.length));
	const selected = [...samplePieces(lines, count), ...fixes].sort((a, b) => a.start - b.start);
	let spare = capacity - fixes.length;
	let remaining = lines.reduce((sum, { start, end }) => sum + end - start - 2, 0);
	const outline: Summary['outline'][number][] = [];
	for (const { start, end } of selected) {
		const size = end - start;
		const interior = Math.max(0, size - 2);
		const extra = remaining ? Math.min(interior, Math.round((spare * interior) / remaining)) : 0;
		remaining -= interior;
		spare -= extra;
		const samples = Math.min(size, extra + 2);
		for (let j = 0; j < samples; j++) {
			const sample = route[start + Math.round((j * (size - 1)) / (extra + 1))];
			if (!sample) throw new Error('unreadable');
			const { latitude, longitude } = sample;
			outline.push({
				latitude,
				longitude,
				...(outline.length > 0 && j === 0 ? { startsSegment: true } : {})
			});
		}
	}
	return outline;
}

export function split(hike: LibraryHike, revision: string, address: string): Records {
	const { id, source, title, date, kind, tint, figures, ...rest } = hike;
	return {
		summary: {
			address,
			outing: outing(hike),
			notes: hike.notes,
			placeNames: hike.places.map((place) => place.name),
			id,
			revision,
			source,
			title,
			date,
			kind,
			tint,
			figures,
			outline: outlineOf(rest.route)
		},
		detail: { id, revision, ...rest }
	};
}

// The first v2 draft sampled the entire route at uniform intervals.
// Keep those rows readable until their next save regenerates the sketch.
function matchesEarlierOutline(saved: Summary['outline'], route: LibraryHike['route']) {
	const last = route.length - 1;
	const steps = Math.min(last, limit - 1);
	if (saved.length !== steps + 1) return false;
	let previous = -1;
	return saved.every((point, i) => {
		const index = Math.round((i * last) / steps);
		const sample = route[index];
		let gap = false;
		for (let j = previous + 1; j <= index; j++) if (route[j]?.startsSegment === true) gap = true;
		previous = index;
		return (
			sample?.latitude === point.latitude &&
			sample.longitude === point.longitude &&
			point.startsSegment === (gap ? true : undefined)
		);
	});
}

function currentDetail(stored: unknown) {
	const updated = withSurfaceRuns(stored);
	return updated && typeof updated === 'object' && 'original' in updated
		? { ...updated, original: withSurfaceRuns(updated.original) }
		: updated;
}

export function checked(summary: unknown, stored: unknown): Records | null {
	const detail = currentDetail(stored);
	if (summary === undefined && detail === undefined) return null;
	if (!validSummary(summary) || !detailSchema.safeParse(detail).success)
		throw new Error('unreadable');
	const line = detail as Detail;
	const current = checkPair(summary, line);
	checkOuting(current, line);
	return { summary: current, detail: line };
}

function checkPair(summary: Summary, line: Detail) {
	if (summary.id !== line.id || summary.revision !== line.revision) throw new Error('unreadable');
	checkNames(summary, line);
	const outline = outlineOf(line.route);
	if (sameOutline(summary.outline, outline)) return summary;
	// An earlier projection spent slots only on drawable pieces. Accept
	// that exact outline (or the original uniform one) before regenerating it.
	if (
		!sameOutline(summary.outline, outlineOf(line.route, false)) &&
		!matchesEarlierOutline(summary.outline, line.route)
	)
		throw new Error('unreadable');
	return { ...summary, outline };
}

function sameOutline(saved: Summary['outline'], projected: Summary['outline']) {
	return (
		saved.length === projected.length &&
		projected.every(({ latitude, longitude, startsSegment }, index) => {
			const point = saved[index];
			return (
				point?.latitude === latitude &&
				point.longitude === longitude &&
				point.startsSegment === startsSegment
			);
		})
	);
}

export function join({ summary, detail }: Records): LibraryHike {
	const { id, source, title, date, kind, tint, figures } = summary;
	const { route, startsAt, analysis, recorded, sharedBy, notes, places } = detail;
	return {
		id,
		source,
		title,
		date,
		kind,
		tint,
		figures,
		route,
		startsAt,
		analysis,
		recorded,
		sharedBy,
		notes,
		places,
		...(detail.original && { original: detail.original })
	};
}

// v2 kept notes and places only in the detail. v3 and v4 already
// assigned addresses. Every earlier pair needs the clock from its line.
export function upgradedSummary(summary: unknown, stored: unknown, address: string | null) {
	const detail = currentDetail(stored);
	if (
		!detailSchema.safeParse(detail).success ||
		!summary ||
		typeof summary !== 'object' ||
		'outing' in summary
	)
		throw new Error('unreadable');
	const line = detail as Detail;
	if (address && ('address' in summary || 'placeNames' in summary || 'notes' in summary))
		throw new Error('unreadable');
	const extra = address
		? { address, notes: line.notes, placeNames: line.places.map((place) => place.name) }
		: {};
	const row = { ...summary, ...extra, outing: null };
	if (!validSummary(row)) throw new Error('unreadable');
	const current = checkPair(row, line);
	const projected = { ...current, outing: outing({ ...current, ...line }) };
	if (!validSummary(projected)) throw new Error('unreadable');
	return projected;
}

function checkNames(summary: Summary, line: Detail) {
	if (
		summary.notes !== line.notes ||
		summary.placeNames.length !== line.places.length ||
		line.places.some((place, i) => place.name !== summary.placeNames[i])
	)
		throw new Error('unreadable');
}

function checkOuting(summary: Summary, line: Detail) {
	const actual = outing({ ...summary, ...line });
	const saved = summary.outing;
	if (!actual || !saved) {
		if (actual !== saved) throw new Error('unreadable');
		return;
	}
	if (
		actual.start !== saved.start ||
		actual.moving !== saved.moving ||
		actual.distance !== saved.distance ||
		actual.climb !== saved.climb ||
		actual.highest !== saved.highest
	)
		throw new Error('unreadable');
}
