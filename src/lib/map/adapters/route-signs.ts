// HikingRoutesStyle.swift. Place candidates along the joined lines of
// the finished tile, considering higher ranks first on shared ways. Let
// MapLibre settle collisions across tile edges and with basemap labels.
import type { GeoJSONVTFeature, GeoJSONVTFeaturePoint } from '@maplibre/geojson-vt';
import { EXTENT } from '../routes/route-grid.ts';
import type { waymark } from '../style/waymarks.ts';

type Point = [number, number];
type Sign = NonNullable<ReturnType<typeof waymark>>;
const unit = EXTENT / 512;
function rule(zoom: number) {
	if (zoom < 8) return { minimum: 4, spacing: 400, repeat: 200, margin: 30 };
	if (zoom < 9) return { minimum: 3, spacing: 300, repeat: 150, margin: 30 };
	if (zoom < 12) return { minimum: 2, spacing: 150, repeat: 100, margin: 10 };
	return { minimum: 1, spacing: 300, repeat: 50, margin: 10 };
}

function distance(a: Point, b: Point) {
	return Math.hypot(a[0] - b[0], a[1] - b[1]) / unit;
}

function* positions(line: Point[], spacing: number): Generator<Point> {
	const start = line[0];
	if (!start) return;
	let length = 0;
	let previous = start;
	for (const next of line) {
		length += distance(previous, next);
		previous = next;
	}
	const interval = length / Math.max(1, Math.floor(length / spacing));
	let ahead = interval / 2;
	previous = start;
	for (const next of line) {
		const d = distance(previous, next);
		while (d > 0 && ahead < d) {
			const t = ahead / d;
			yield [
				Math.round(previous[0] + t * (next[0] - previous[0])),
				Math.round(previous[1] + t * (next[1] - previous[1]))
			];
			ahead += interval;
		}
		ahead -= d;
		previous = next;
	}
}

interface Placed {
	point: Point;
	sign: Sign;
}
function nearby(placed: Placed[], point: Point, sign: Sign, style: ReturnType<typeof rule>) {
	return placed.some(({ point: other, sign: seen }) => {
		const same = seen.icon === sign.icon && seen.text === sign.text;
		return distance(point, other) < 16 + (same ? style.repeat : style.margin);
	});
}

export function routeSigns(features: GeoJSONVTFeature[], zoom: number) {
	const style = rule(zoom);
	const signs: GeoJSONVTFeaturePoint[] = [];
	const placed: Placed[] = [];
	for (const feature of features) {
		if (feature.type !== 2 || !feature.tags) continue;
		const { marks, ...tags } = feature.tags as { marks: Sign[]; mask: number; members: string };
		// Do not write the drawing instructions into every stroke.
		feature.tags = tags;
		const choices = marks.filter((sign) => sign.rank >= style.minimum);
		if (!choices.length) continue;
		for (const line of feature.geometry) {
			for (const point of positions(line, style.spacing)) {
				if (point.some((value) => value < 0 || value >= EXTENT)) continue;
				const sign = choices.find((value) => !nearby(placed, point, value, style));
				if (!sign) continue;
				placed.push({ point, sign });
				signs.push({ type: 1, geometry: [point], tags: { ...sign, members: tags.members } });
			}
		}
	}
	return signs;
}
