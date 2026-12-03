//
// What a stretch of trail is underfoot and how demanding it is, read off
// OpenStreetMap's tags as the iOS app reads them (TrailSurface.swift,
// TrailDifficulty.swift): a handful of categories a hiker plans around, and
// two honest ways of not knowing, `unknown` for a trail with no such tag and
// `unmapped` for no trail at all.
//
// The values are the app's raw values, so a breakdown here and one stored by
// the app name the same things. What each is called, and its color, is the
// screen's to say.
//

import type { TrailTags } from './trail-graph-square-file.ts';

/** The surfaces, in the order a legend reads them: hardest first, the two ways of not knowing last. */
export const SURFACES = ['paved', 'gravel', 'ground', 'rock', 'unknown', 'unmapped'] as const;
export type TrailSurface = (typeof SURFACES)[number];

/** OpenStreetMap's six SAC grades, easiest first, then the two ways of not knowing. */
export const DIFFICULTIES = [
	'hiking',
	'mountain_hiking',
	'demanding_mountain_hiking',
	'alpine_hiking',
	'demanding_alpine_hiking',
	'difficult_alpine_hiking',
	'unknown',
	'unmapped'
] as const;
export type TrailDifficulty = (typeof DIFFICULTIES)[number];

/** A difficulty OpenStreetMap was asked about and answered: one of the six grades. */
export type SacGrade = Exclude<TrailDifficulty, 'unknown' | 'unmapped'>;

/** Whether `category` came from OpenStreetMap's tagging, rather than its absence. */
export function isSurveyed<Category extends TrailSurface | TrailDifficulty>(
	category: Category
): category is Exclude<Category, 'unknown' | 'unmapped'> {
	return category !== 'unknown' && category !== 'unmapped';
}

/** OpenStreetMap's `surface` values, by the category each is (TrailSurface.swift:82-99). */
const SURFACE_VALUES: ReadonlyMap<string, TrailSurface> = new Map([
	...valuesOf('paved', [
		'paved',
		'asphalt',
		'chipseal',
		'concrete',
		'concrete:lanes',
		'concrete:plates',
		'paving_stones',
		'paving_stones:lanes',
		'grass_paver',
		'sett',
		'cobblestone',
		'unhewn_cobblestone',
		'bricks',
		'brick',
		'metal',
		'metal_grid',
		'wood',
		'stone',
		'rubber',
		'tartan',
		'acrylic'
	]),
	...valuesOf('gravel', [
		'gravel',
		'fine_gravel',
		'compacted',
		'pebblestone',
		'shells',
		'gravel_turf'
	]),
	...valuesOf('ground', [
		'unpaved',
		'ground',
		'dirt',
		'earth',
		'soil',
		'grass',
		'mud',
		'sand',
		'woodchips',
		'snow',
		'ice',
		'salt',
		'clay'
	]),
	...valuesOf('rock', ['rock', 'bare_rock', 'scree', 'stepping_stones'])
]);

/**
 * `tracktype`, a firmness grade a track carries in place of a surface often
 * enough to count (TrailSurface.swift:137-147): grade1 is solid, grade2 and
 * grade3 gravel and hardcore, grade4 and grade5 soil and grass.
 */
const TRACKTYPE_VALUES: ReadonlyMap<string, TrailSurface> = new Map([
	['grade1', 'paved'],
	['grade2', 'gravel'],
	['grade3', 'gravel'],
	['grade4', 'ground'],
	['grade5', 'ground']
]);

const GRADES: ReadonlySet<string> = new Set(DIFFICULTIES.filter((grade) => isSurveyed(grade)));

function valuesOf(category: TrailSurface, values: readonly string[]): [string, TrailSurface][] {
	return values.map((value) => [value, category]);
}

/**
 * The surface a trail tagged `tags` is (TrailSurface.swift:108-135). A way
 * that changes partway, `surface=gravel;dirt`, is read by its first value,
 * and a surface this build does not know leaves the answer to `tracktype`.
 */
export function surfaceOf({ surface, tracktype }: TrailTags): TrailSurface {
	const first = surface?.split(';').find((value) => value.length > 0) ?? surface;
	return (
		(first === undefined ? undefined : SURFACE_VALUES.get(normalized(first))) ??
		(tracktype === undefined ? undefined : TRACKTYPE_VALUES.get(normalized(tracktype))) ??
		'unknown'
	);
}

/** The difficulty a trail tagged `tags` is: its SAC grade, or `unknown` for none this build knows. */
export function difficultyOf({ sacScale }: TrailTags): TrailDifficulty {
	const grade = sacScale === undefined ? '' : normalized(sacScale);
	return isGrade(grade) ? grade : 'unknown';
}

function isGrade(value: string): value is SacGrade {
	return GRADES.has(value);
}

/** A tag's value, trimmed of white space and lowercased, as the app compares it. */
function normalized(value: string): string {
	return value.trim().toLowerCase();
}
