import { continuousLongitudes, longitudeNear, type Coordinate } from '#lib/general/geodesy.ts';
import { formatDistance, formatDuration, formatElevation } from '#lib/general/formatting.ts';
import { routeProfile } from '#lib/hikes/route-profile.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';

export function location(p: Coordinate) {
	return p.latitude.toFixed(5) + ', ' + p.longitude.toFixed(5);
}

function chart(name: string, path: string, height: number) {
	return `<svg role="img" aria-label="${name}" viewBox="-10 -10 620 ${String(height + 20)}"><path d="${path}"/></svg>`;
}

type Pins = readonly { coordinate: Coordinate | null }[];
function projection(points: Coordinate[]) {
	let west = Infinity,
		east = -Infinity,
		north = -Infinity,
		south = Infinity;
	for (const p of points) {
		west = Math.min(west, p.longitude);
		east = Math.max(east, p.longitude);
		south = Math.min(south, p.latitude);
		north = Math.max(north, p.latitude);
	}
	const cos = Math.cos(((south + north) * Math.PI) / 360);
	const scale = Math.min(
		520 / Math.max(0.001, (east - west) * cos),
		270 / Math.max(0.001, north - south)
	);
	function project(p: Coordinate) {
		const x = 300 + (p.longitude - (west + east) / 2) * cos * scale;
		const y = 170 - (p.latitude - (north + south) / 2) * scale;
		return x.toFixed(2) + ' ' + y.toFixed(2);
	}
	return { project, span: formatDistance((600 / scale) * 111195, 'en-US') };
}

function markers(groups: Map<string, string[]>) {
	return Array.from(groups, ([xy, labels]) => {
		const names = labels.join(', ');
		const caption =
			labels.length > 1 ? String(labels[0]) + ' +' + String(labels.length - 1) : names;
		return `<g transform="translate(${xy})"><title>${names}</title><circle r="7"/><text y="-12" text-anchor="middle">${caption}</text></g>`;
	}).join('');
}
export function map(hike: SharedHike | null, photos: Pins, parent?: Coordinate) {
	const route = continuousLongitudes(hike?.route ?? []);
	const pins: { point: Coordinate; label: string }[] = [];
	const first = route[0],
		last = route.at(-1);
	if (first && last) pins.push({ point: first, label: 'Start' }, { point: last, label: 'Finish' });
	if (parent) pins.push({ point: parent, label: 'Start' });
	hike?.places.forEach((point, i) => pins.push({ point, label: 'P' + String(i + 1) }));
	photos.forEach(({ coordinate }, i) => {
		if (coordinate) pins.push({ point: coordinate, label: 'F' + String(i + 1) });
	});
	if (!pins.length) return '<p>No locations supplied.</p>';
	const reference = first ?? pins[0]?.point;
	if (!reference) throw new Error();
	const points = pins.map(({ point }) => ({
		...point,
		longitude: longitudeNear(point.longitude, reference.longitude)
	}));
	const { project, span } = projection([...route, ...points]);
	const d = route.map((p, i) => (i === 0 || p.startsSegment ? 'M' : 'L') + project(p)).join('');
	const groups = new Map<string, string[]>();
	points.forEach((p, i) => {
		const key = project(p);
		const labels = groups.get(key) ?? [];
		labels.push(String(pins[i]?.label));
		groups.set(key, labels);
	});
	return `<svg role="img" aria-label="${hike ? 'Route map' : 'Photo map'}, north up" viewBox="-10 -10 620 360"><path d="${d}"/>${markers(groups)}</svg>
 <p>North up · About ${span} across · P = place · F = photo · + = shared pin</p>`;
}

function profile(hike: SharedHike) {
	const data = routeProfile(hike.route);
	if (!data) return '<p>No height data</p>';
	const breaks: boolean[] = [];
	let broke = false;
	for (const point of hike.route) {
		if (point.startsSegment) broke = true;
		if (point.elevation !== undefined) {
			breaks.push(broke);
			broke = false;
		}
	}
	const width = Math.max(1, data.endMeters - data.startMeters);
	const span = Math.max(1, data.maximumMeters - data.minimumMeters);
	const d = data.samples
		.map((p, i) => {
			const x = ((p.distanceMeters - data.startMeters) * 600) / width;
			const y = ((data.maximumMeters - p.elevationMeters) * 120) / span;
			return (i === 0 || breaks[i] ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2);
		})
		.join('');
	return chart('Elevation by distance', d, 120);
}

export function plot(hike: SharedHike, photos: Pins) {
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
 ${map(hike, photos)}<p>North up · Start ${location(first)} · Finish ${location(last)}</p>${profile(hike)}`;
}
