import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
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
function kilometers(text: string | null) {
	if (!text) return null;
	return /^(?:\d{1,6}(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(text)
		? Number(text.replace(',', '.'))
		: NaN;
}

export function readFilters(
	params: URLSearchParams
): TrailFilters | 'length' | 'range' | 'invalid' {
	const minimum = kilometers(params.get('min'));
	const maximum = kilometers(params.get('max'));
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
	const ranked = trails
		.filter((t) => matches(t, filters))
		.map((trail) => ({ trail, distance: distanceMeters(center, trail.coordinate) }));
	ranked.sort((a, b) => {
		const first = a.trail;
		const second = b.trail;
		if (filters.sort === 'length' && first.lengthMeters !== second.lengthMeters)
			return first.lengthMeters - second.lengthMeters;
		if (filters.sort === 'name') {
			const order = names.compare(first.name, second.name);
			if (order) return order;
		}
		return a.distance - b.distance || first.relationId - second.relationId;
	});
	return { count: ranked.length, trails: ranked.slice(0, limit).map((entry) => entry.trail) };
}
