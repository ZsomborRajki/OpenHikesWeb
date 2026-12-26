import { continuousLongitudes, type Coordinate } from '#lib/general/geodesy.ts';
import { formatDistance, formatDuration, formatElevation } from '#lib/general/formatting.ts';
import { routeProfile } from '#lib/hikes/route-profile.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';

export function location(p: Coordinate) {
	return p.latitude.toFixed(5) + ', ' + p.longitude.toFixed(5);
}

function chart(name: string, path: string, height: number) {
	return `<svg role="img" aria-label="${name}" viewBox="-10 -10 620 ${String(height + 20)}"><path d="${path}"/></svg>`;
}

function map(hike: SharedHike) {
	const route = continuousLongitudes(hike.route);
	let west = Infinity,
		east = -Infinity,
		north = -Infinity,
		south = Infinity;
	for (const p of route) {
		west = Math.min(west, p.longitude);
		east = Math.max(east, p.longitude);
		south = Math.min(south, p.latitude);
		north = Math.max(north, p.latitude);
	}
	const cos = Math.cos(((south + north) * Math.PI) / 360);
	const scale = Math.min(
		600 / Math.max(1e-8, (east - west) * cos),
		340 / Math.max(1e-8, north - south)
	);
	const d = route
		.map((p, i) => {
			const x = 300 + (p.longitude - (west + east) / 2) * cos * scale;
			const y = 170 - (p.latitude - (north + south) / 2) * scale;
			return (i === 0 || p.startsSegment ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2);
		})
		.join('');
	return chart('Route map, north up', d, 340);
}

function profile(hike: SharedHike) {
	const data = routeProfile(hike.route);
	if (!data) return '<p>No height data</p>';
	const width = Math.max(1, data.endMeters - data.startMeters);
	const span = Math.max(1, data.maximumMeters - data.minimumMeters);
	const d = data.samples
		.map((p, i) => {
			const x = ((p.distanceMeters - data.startMeters) * 600) / width;
			const y = ((data.maximumMeters - p.elevationMeters) * 120) / span;
			return (
				(i === 0 || hike.route[i]?.startsSegment ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2)
			);
		})
		.join('');
	return chart('Elevation by distance', d, 120);
}

export function plot(hike: SharedHike) {
	const f = hike.figures;
	const stats = [
		['Distance', f.distanceMeters, formatDistance],
		['Ascent', f.ascentMeters, formatElevation],
		['Descent', f.descentMeters, formatElevation],
		['Highest', f.highestMeters, formatElevation],
		['Lowest', f.lowestMeters, formatElevation],
		['Duration', f.durationSeconds, formatDuration],
		['Moving', f.movingSeconds, formatDuration],
		['Estimated', f.estimatedSeconds, formatDuration]
	] as const;
	const figures = stats.flatMap(([label, value, format]) =>
		value === null ? [] : [label + ' ' + format(value, 'en-US')]
	);
	const first = hike.route[0],
		last = hike.route.at(-1);
	if (!first || !last) throw new Error();
	return `<h2>Route</h2><p>${figures.join(' · ')}</p>
 ${map(hike)}<p>North up · Start ${location(first)} · End ${location(last)}</p>${profile(hike)}`;
}
