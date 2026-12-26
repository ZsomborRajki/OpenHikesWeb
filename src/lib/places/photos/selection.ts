// CommonsTrailPhotos, CommonsAreaPhotos and CommonsPhotoPicker.swift.
// One photographer gets three first choices. Later photos can only
// fill uncovered stretches or cells, one per gap.
import { longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import { along, coverArea } from './coverage.ts';

import type { RoutePoint } from '#lib/hikes/route.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { MapArea } from '#lib/map/map-surface.ts';
import { corridor, type Pause } from '../place-search.ts';
import type { Candidate } from './media.ts';

export interface Placed {
	photo: Candidate;
	pin: Coordinate;
	meters: number;
}
interface Pick extends Placed {
	bucket: number;
	score: number;
	local: number;
}

function closer(a: Pick, b: Pick) {
	return a.score - b.score || a.photo.id - b.photo.id;
}
function choose(photos: Pick[], limit: number) {
	const authors = new Map<string, number>();
	const best = new Map<number, Pick>();
	const rest: Pick[] = [];
	const gaps = new Map<number, Pick>();
	for (const p of photos.sort(closer)) {
		const name = p.photo.author;
		const count = authors.get(name) ?? 0;
		authors.set(name, count + 1);
		if (count >= 3) {
			if (!gaps.has(p.bucket)) gaps.set(p.bucket, p);
			continue;
		}
		const previous = best.get(p.bucket);
		if (!previous) best.set(p.bucket, p);
		else if (
			p.local < previous.local ||
			(p.local === previous.local && p.photo.id < previous.photo.id)
		) {
			rest.push(previous);
			best.set(p.bucket, p);
		} else rest.push(p);
	}
	const extra = [...gaps.values()].filter((p) => !best.has(p.bucket));
	return [...best.values(), ...rest.sort(closer), ...extra]
		.slice(0, limit)
		.sort((a, b) => a.meters - b.meters || a.photo.id - b.photo.id);
}

export function trailPhotos(route: readonly RoutePoint[]) {
	const length = routeLengthMeters(route);
	return {
		squares: along(route, length),
		async choose(photos: Candidate[], pause?: Pause) {
			const search = await corridor(route, pause);
			const placed: Pick[] = [];
			for (const photo of photos) {
				const nearest = await search?.measure(photo);
				if (!nearest || nearest.off > 100) continue;
				const { pin, meters, off } = nearest;
				placed.push({
					pin,
					meters,
					photo,
					bucket: Math.min(11, Math.floor((meters * 12) / Math.max(length, 1))),
					score: off,
					local: off
				});
			}
			return choose(placed, 12);
		}
	};
}

// RouteGeometry.metersPerDegreeLatitude and CommonsAreaPhotos' 10 km cap.

export function areaPhotos({ center, bounds }: MapArea) {
	const north = 111320;
	const east = north * Math.cos((center.latitude * Math.PI) / 180);
	const w = Math.min(10000, ((bounds.east - bounds.west) * east) / 2);
	const h = Math.min(10000, ((bounds.north - bounds.south) * north) / 2);
	return {
		squares: coverArea(center, w, h, east, north),
		choose(photos: Candidate[]) {
			const kept: Pick[] = [];
			for (const photo of photos) {
				const longitude = longitudeNear(photo.longitude, center.longitude);
				const x = (longitude - center.longitude) * east,
					y = (photo.latitude - center.latitude) * north;
				const meters = Math.hypot(x, y);
				if (
					meters > 10000 ||
					longitude < bounds.west ||
					longitude > bounds.east ||
					photo.latitude < bounds.south ||
					photo.latitude > bounds.north
				)
					continue;
				const col = cell(x, w),
					row = cell(y, h);
				const local = Math.hypot(x - col.middle, y - row.middle);
				kept.push({
					photo,
					pin: { latitude: photo.latitude, longitude },
					meters,
					score: meters,
					local,
					bucket: col.index + 4 * row.index
				});
			}
			return choose(kept, 16);
		}
	};
}
function cell(offset: number, reach: number) {
	const width = Math.max(1, reach) / 2;
	const index = Math.max(0, Math.min(3, Math.floor((offset + reach) / width)));
	return { index, middle: (index + 0.5) * width - reach };
}
