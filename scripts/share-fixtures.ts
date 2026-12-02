//
// Writes the golden share documents in src/lib/hikes/fixtures/: what the
// suites open, and what the iOS app's encoder tests compare against.
//
//   node scripts/share-fixtures.ts && npx prettier --write src/lib/hikes/fixtures
//
// The walk is the Thumsee Loop of e2e/fixtures/thumsee-loop.gpx, given a
// ten-minute pause at its far end. The trail is drawn by hand above the
// Königssee. Their figures are written out here, as the app would send its
// own, rather than worked out: the viewer shows a document's figures as they
// came.
//

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { RoutePoint } from '#lib/hikes/route.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { ShareDocument } from '#lib/hikes/share-document.ts';
import { encodeLine } from '#lib/hikes/share-line.ts';

const ROOT = path.join(import.meta.dirname, '..');
const FIXTURES = path.join(ROOT, 'src/lib/hikes/fixtures');
const PAUSE_SECONDS = 600;
/** Where the walk pauses: the far end of the loop. */
const PAUSE_INDEX = 24;

function thumseeWalk(): ShareDocument {
	const route = recordedRoute();
	const last = route.at(-1)?.seconds ?? 0;
	return {
		format: 'openhikes.share',
		version: 1,
		title: 'Thumsee Loop',
		date: '2026-06-12',
		kind: 'walk',
		recorded: true,
		sharedBy: 'Anna',
		notes: 'Clear water, and the bench at the far end is in the sun all afternoon.',
		tint: '#1B7F3B',
		line: encodeLine(route),
		figures: {
			distanceMeters: Math.round(routeLengthMeters(route)),
			ascentMeters: 202,
			descentMeters: 202,
			highestMeters: 721,
			lowestMeters: 519,
			durationSeconds: last,
			movingSeconds: last - PAUSE_SECONDS,
			estimatedSeconds: null
		},
		places: [
			{ latitude: 47.7165, longitude: 12.8411, name: 'Bench', kind: 'viewpoint', note: null },
			{
				latitude: 47.7165,
				longitude: 12.8661,
				name: 'Parking by the Lake',
				kind: 'parking',
				note: 'Free before nine.'
			}
		]
	};
}

/** The GPX file's points, timed from the first, with the pause put in. */
function recordedRoute(): RoutePoint[] {
	const gpx = readFileSync(path.join(ROOT, 'e2e/fixtures/thumsee-loop.gpx'), 'utf8');
	const points = gpx.matchAll(
		/<trkpt lat="([^"]+)" lon="([^"]+)">\s*<ele>([^<]+)<\/ele>\s*<time>([^<]+)<\/time>/g
	);
	let start: number | null = null;
	return Array.from(points, ([, latitude, longitude, elevation, time], index): RoutePoint => {
		const at = Date.parse(time ?? '') / 1000;
		start ??= at;
		const paused = index > PAUSE_INDEX ? PAUSE_SECONDS : 0;
		return {
			latitude: Number(latitude),
			longitude: Number(longitude),
			elevation: Number(elevation),
			seconds: at - start + paused,
			...(index === PAUSE_INDEX + 1 ? { startsSegment: true } : {})
		};
	});
}

function drawnTrail(): ShareDocument {
	const route: RoutePoint[] = [
		{ latitude: 47.5905, longitude: 12.9871, elevation: 603 },
		{ latitude: 47.5872, longitude: 12.9848, elevation: 690 },
		{ latitude: 47.5841, longitude: 12.9802, elevation: 812 },
		{ latitude: 47.5818, longitude: 12.9739, elevation: 948 },
		{ latitude: 47.5799, longitude: 12.9671, elevation: 1105 },
		{ latitude: 47.5787, longitude: 12.9606, elevation: 1251 },
		{ latitude: 47.5779, longitude: 12.9552, elevation: 1374 },
		{ latitude: 47.5775, longitude: 12.9512, elevation: 1420 }
	];
	return {
		format: 'openhikes.share',
		version: 1,
		title: 'Up to the Kühroint Hut',
		date: '2026-09-06',
		kind: 'trail',
		recorded: false,
		sharedBy: null,
		notes: null,
		tint: '#C2410C',
		line: encodeLine(route),
		figures: {
			distanceMeters: Math.round(routeLengthMeters(route)),
			ascentMeters: 817,
			descentMeters: 0,
			highestMeters: 1420,
			lowestMeters: 603,
			durationSeconds: null,
			movingSeconds: null,
			estimatedSeconds: 8580
		},
		places: [
			{ latitude: 47.5775, longitude: 12.9512, name: 'Kühroint', kind: 'shelter', note: null }
		]
	};
}

for (const [name, document] of [
	['thumsee-walk', thumseeWalk()],
	['drawn-trail', drawnTrail()]
] as const) {
	writeFileSync(path.join(FIXTURES, `${name}.share.json`), `${JSON.stringify(document)}\n`);
}
