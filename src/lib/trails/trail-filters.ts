import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { METERS_PER_MILE } from '#lib/general/units.ts';
import { COLORS } from './curated-trail-facts.ts';
import type { CuratedTrail } from './trail-cell-library.ts';

export const NETWORKS = ['lwn', 'rwn', 'nwn', 'iwn'] as const;
const ORDERS = ['distance', 'length', 'name'] as const;

export interface TrailFilters {
	readonly minimum: number | null;
	readonly maximum: number | null;
	readonly loops: boolean;
	readonly network: (typeof NETWORKS)[number] | null;
	readonly color: (typeof COLORS)[number] | null;
	readonly sort: (typeof ORDERS)[number];
}

export const ALL_TRAILS: TrailFilters = {
	minimum: null,
	maximum: null,
	loops: false,
	network: null,
	color: null,
	sort: 'distance'
};

// Accept a decimal comma on keyboards that use it, but never a partial
// number. A mistyped bound should not silently remove the constraint.
function lengthInput(text: string | null) {
	if (!text) return null;
	return /^(?:\d{1,6}(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(text)
		? Number(text.replace(',', '.'))
		: NaN;
}

// A draft retains what was typed, including mistakes, in the unit it
// was typed in. Only the displayed string changes with the preference.
interface LengthDraft {
	readonly text: string;
	readonly miles: boolean;
}

export const MAX_KILOMETERS = 999_999.999;
const MAX_MILES = Math.floor((MAX_KILOMETERS * 1_000_000) / METERS_PER_MILE) / 1000;

export function lengthDraft(kilometers: number | null): LengthDraft {
	return { text: kilometers === null ? '' : String(kilometers), miles: false };
}

function kilometers({ text, miles }: LengthDraft) {
	const input = lengthInput(text.trim());
	if (input === null || !miles) return input;
	return input <= MAX_MILES ? Math.round(input * METERS_PER_MILE) / 1000 : NaN;
}

export function shownLength(draft: LengthDraft, miles: boolean) {
	const value = kilometers(draft);
	if (miles === draft.miles || value === null || Number.isNaN(value)) return draft.text;
	return String(
		miles ? Math.min(MAX_MILES, Math.round((value * 1_000_000) / METERS_PER_MILE) / 1000) : value
	);
}

export function readFilters(
	params: URLSearchParams,
	drafts?: { min: LengthDraft; max: LengthDraft }
): TrailFilters | 'length' | 'range' | 'invalid' {
	const minimum = drafts ? kilometers(drafts.min) : lengthInput(params.get('min'));
	const maximum = drafts ? kilometers(drafts.max) : lengthInput(params.get('max'));
	if (Number.isNaN(minimum) || Number.isNaN(maximum)) return 'length';
	if (minimum !== null && maximum !== null && minimum > maximum) return 'range';
	return choices(params, minimum, maximum);
}
function choices(
	params: URLSearchParams,
	minimum: number | null,
	maximum: number | null
): TrailFilters | 'invalid' {
	const network = NETWORKS.find((value) => value === params.get('network')) ?? null;
	const color = COLORS.find((value) => value === params.get('color')) ?? null;
	const sort = ORDERS.find((value) => value === (params.get('sort') ?? 'distance'));
	if (!sort || (params.get('network') && !network) || (params.get('color') && !color))
		return 'invalid';
	if (params.has('loops') && params.get('loops') !== '1') return 'invalid';
	return { minimum, maximum, loops: params.has('loops'), network, color, sort };
}

function matches(trail: CuratedTrail, filters: TrailFilters): boolean {
	const { facts, lengthMeters } = trail;
	const { minimum, maximum, loops, network, color } = filters;
	return (
		(minimum === null || lengthMeters >= minimum * 1000) &&
		(maximum === null || lengthMeters <= maximum * 1000) &&
		(!loops || facts.shape === 'loop') &&
		(!network || facts.network?.toLowerCase() === network) &&
		(!color || facts.waymark?.color === color)
	);
}

// Pin collation so a shared link shows the same page in different locales.
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export function trailPage(
	trails: readonly CuratedTrail[],
	center: Coordinate,
	filters: TrailFilters,
	limit: number
) {
	interface Entry {
		trail: CuratedTrail;
		distance: number;
	}
	function compare(a: Entry, b: Entry) {
		const first = a.trail;
		const second = b.trail;
		if (filters.sort === 'length' && first.lengthMeters !== second.lengthMeters)
			return first.lengthMeters - second.lengthMeters;
		if (filters.sort === 'name') {
			const order = names.compare(first.name, second.name);
			if (order) return order;
		}
		return a.distance - b.distance || first.relationId - second.relationId;
	}
	// Keep only the best page. Most candidates lose to the last row
	// without another comparison, even when comparing names.
	const ranked: Entry[] = [];
	let count = 0;
	for (const trail of trails) {
		if (!matches(trail, filters)) continue;
		count++;
		const entry = { trail, distance: distanceMeters(center, trail.coordinate) };
		const last = ranked.at(-1);
		if (last && ranked.length === limit && compare(entry, last) >= 0) continue;
		const index = ranked.findIndex((other) => compare(entry, other) < 0);
		if (index < 0) ranked.push(entry);
		else ranked.splice(index, 0, entry);
		if (ranked.length > limit) ranked.pop();
	}
	return { count, trails: ranked.map(({ trail }) => ({ ...trail })) };
}
