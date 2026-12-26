import { interpolate, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import { legMeters, routeLengthMeters } from './route-statistics.ts';
import type { RoutePoint } from './route.ts';

export interface Warning {
	readonly headline: string;
	readonly issuer: string;
	readonly area: string;
	readonly description: string;
	readonly instruction: string;
	readonly expires: number;
	readonly ends?: number;
}

export function validUntil(warning: Warning) {
	return Math.min(warning.expires, warning.ends ?? Infinity);
}

export interface Forecast {
	readonly issued: number;
	readonly zone: string;
	readonly days: readonly {
		day: string;
		low: number;
		high: number;
		condition: string;
		wind: number;
		sunrise: string | null;
		sunset: string | null;
	}[];
	readonly hours: readonly {
		time: string;
		temperature: number;
		condition: string;
		wind: number;
		chance: number | null;
	}[];
}

export interface Weather extends Forecast {
	readonly warnings: 'outside' | 'unavailable' | readonly Warning[];
	readonly checked: number;
	readonly served: number;
}

export type ReadWeather = (at: Coordinate, signal: AbortSignal) => Promise<Weather | null>;

export function rounded({ latitude, longitude }: Coordinate): Coordinate {
	return {
		latitude: Math.round(latitude * 100) / 100,
		longitude: Math.round(longitude * 100) / 100
	};
}

// Halfway along the line, regardless of how densely the route was sampled.
// A pause contributes no distance and must never contain the midpoint.
export function forecastPoint(route: readonly RoutePoint[]): Coordinate | null {
	let remaining = routeLengthMeters(route) / 2;
	for (const [start, end] of adjacentPairs(route)) {
		const distance = legMeters(start, end);
		if (distance > 0 && distance >= remaining)
			return rounded(interpolate(start, end, remaining / distance));
		remaining -= distance;
	}
	return null;
}

export function localDay(zone: string, now: number): string {
	return new Intl.DateTimeFormat('sv-SE', {
		timeZone: zone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(now);
}
