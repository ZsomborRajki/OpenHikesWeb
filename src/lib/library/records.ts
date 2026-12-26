// Version one stored a LibraryHike by id. Version two separates its list
// fields from its detail. A new field needs a migration: an older reader
// must never silently discard it on the next save.
import * as z from 'zod/mini';
import { isLinkId } from '#lib/hikes/share-document.ts';
import { DIFFICULTIES, SURFACES } from '#lib/routing/trail-categories.ts';
import type { LibraryHike, Summary } from './hike-library.ts';

const text = z.string().check(z.regex(/\S/));
const count = z.number().check(z.nonnegative());
const fraction = count.check(z.lte(1));
const coordinates = {
	latitude: z.number().check(z.gte(-90), z.lte(90)),
	longitude: z.number().check(z.gte(-180), z.lte(180))
};
const position = { ...coordinates, startsSegment: z.optional(z.boolean()) };
const point = z.strictObject({
	...position,
	elevation: z.optional(z.number()),
	seconds: z.optional(z.number())
});
const source = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('file'), name: text, track: z.int().check(z.nonnegative()) }),
	z.strictObject({ kind: z.literal('link'), linkId: z.string().check(z.refine(isLinkId)) }),
	z.strictObject({ kind: z.literal('trail'), relationId: z.int().check(z.positive()) }),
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
			shares: z.array(z.strictObject({ category: z.enum(categories), meters: count, fraction })),
			totalMeters: count,
			surveyedFraction: fraction
		})
	);
}
const analysis = z.strictObject({
	surface: breakdown(SURFACES),
	difficulty: breakdown(DIFFICULTIES),
	difficultyRuns: z.array(
		z.strictObject({
			category: z.enum(DIFFICULTIES.filter((value) => value !== 'unknown' && value !== 'unmapped')),
			coordinates: z.array(z.object(coordinates)),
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
	route: z.array(point).check(z.minLength(2)),
	startsAt: z.nullable(z.int()),
	analysis: z.nullable(analysis),
	recorded: z.boolean(),
	sharedBy: z.nullable(text),
	notes: z.nullable(z.string()),
	places: z.array(
		z.strictObject({ ...coordinates, name: text, kind: text, note: z.nullable(z.string()) })
	)
};
const hikeSchema = z.strictObject({ ...header, ...body });
const limit = 96;
const summarySchema = z.strictObject({
	...header,
	revision: text,
	outline: z.array(z.strictObject(position)).check(z.minLength(2), z.maxLength(limit))
});
const detailSchema = z.strictObject({ id: text, revision: text, ...body });
type Detail = Omit<LibraryHike, keyof Summary> & Pick<Summary, 'id' | 'revision'>;
export interface Records {
	summary: Summary;
	detail: Detail;
}

export function validHike(value: unknown): value is LibraryHike {
	return hikeSchema.safeParse(value).success;
}

export function validSummary(value: unknown): value is Summary {
	return summarySchema.safeParse(value).success;
}

/** Never draw a shortcut across a pause, even if sampling skipped the point at the break. */
function outlineOf(route: LibraryHike['route']): Summary['outline'] {
	const last = route.length - 1;
	const steps = Math.min(last, limit - 1);
	let previous = -1;
	return Array.from({ length: steps + 1 }, (_, i) => {
		const index = Math.round((i * last) / steps);
		const sample = route[index];
		if (!sample) throw new Error('unreadable');
		const { latitude, longitude } = sample;
		let gap = false;
		for (let j = previous + 1; j <= index; j++) if (route[j]?.startsSegment === true) gap = true;
		previous = index;
		return { latitude, longitude, ...(gap ? { startsSegment: true } : {}) };
	});
}

export function split(hike: LibraryHike, revision: string): Records {
	const { id, source, title, date, kind, tint, figures, ...rest } = hike;
	return {
		summary: {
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

export function checked(summary: unknown, detail: unknown): Records | null {
	if (summary === undefined && detail === undefined) return null;
	if (!validSummary(summary) || !detailSchema.safeParse(detail).success)
		throw new Error('unreadable');
	const line = detail as Detail;
	if (summary.id !== line.id || summary.revision !== line.revision) throw new Error('unreadable');
	const outline = outlineOf(line.route);
	if (
		summary.outline.length !== outline.length ||
		outline.some((point, i) => {
			const saved = summary.outline[i];
			return (
				point.latitude !== saved?.latitude ||
				point.longitude !== saved.longitude ||
				point.startsSegment !== saved.startsSegment
			);
		})
	)
		throw new Error('unreadable');
	return { summary, detail: line };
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
		places
	};
}
