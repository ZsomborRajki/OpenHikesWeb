import { isRepresentable, longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import { MAX_SQUARE_NAMES, validSquare } from '#lib/general/name-square.ts';
import type { Names, ReadNames } from '../name-search.ts';

function near(center: Coordinate | undefined) {
	if (!center) return undefined;
	const longitude = longitudeNear(center.longitude, 0);
	if (!isRepresentable({ latitude: center.latitude, longitude })) return undefined;
	return {
		latitude: Math.round(center.latitude * 10) / 10,
		longitude: Math.round(longitude * 10) / 10
	};
}

function validPlace(row: Omit<Names['places'][number], 'id'>) {
	return (
		typeof row.kind === 'string' &&
		/^(city|town|village|hamlet|peak|pass|hut|lake|valley|range|park)$/.test(row.kind) &&
		validPoint(row)
	);
}
function usable(row: Names['places'][number]) {
	return (
		typeof row.id === 'string' &&
		/^[nwr][1-9]\d*$/.test(row.id) &&
		Number.isSafeInteger(Number(row.id.slice(1))) &&
		validPoint(row)
	);
}
function validPoint(row: Omit<Names['places'][number], 'id'>) {
	return (
		typeof row.name === 'string' &&
		row.name.trim().length > 0 &&
		Number.isFinite(row.latitude) &&
		Number.isFinite(row.longitude) &&
		isRepresentable(row)
	);
}

function bounded(rows: unknown, maximum = 5): boolean {
	return Array.isArray(rows) && rows.length <= maximum;
}

function valid({ trails, places }: Names) {
	if (!bounded(trails) || !bounded(places)) return false;
	const ids = new Set([...trails, ...places].map((row) => row.id));
	return (
		ids.size === trails.length + places.length &&
		trails.every(
			(row) =>
				usable(row) &&
				row.kind === 'trail' &&
				Number.isSafeInteger(row.relationId) &&
				row.id === 'r' + String(row.relationId)
		) &&
		places.every((row) => usable(row) && validPlace(row))
	);
}

export function httpNames(
	send: (url: string, options: RequestInit) => Promise<Response>
): ReadNames {
	return async (q, center, signal) => {
		let response;
		try {
			response = await send('/api/search', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ q, near: near(center) }),
				signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
				cache: 'no-store',
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				redirect: 'error'
			});
		} catch {
			return 'offline';
		}
		if (response.status === 429) return 'limited';
		if (!response.ok) return 'unavailable';
		try {
			const results = (await response.json()) as Names;
			return valid(results) ? results : 'unavailable';
		} catch {
			return 'unavailable';
		}
	};
}

export function httpNameSquare(send: (url: string, options: RequestInit) => Promise<Response>) {
	return async (square: string, signal: AbortSignal) => {
		if (!validSquare(square)) throw new Error('Invalid square');
		const response = await send('/api/search/square', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ square }),
			signal,
			cache: 'no-store',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			redirect: 'error'
		});
		if (!response.ok) throw new Error('Names unavailable');
		const rows = (await response.json()) as readonly Omit<Names['places'][number], 'id'>[];
		if (!bounded(rows, MAX_SQUARE_NAMES) || !rows.every((row) => validPlace(row)))
			throw new Error('Invalid names');
		return rows;
	};
}
