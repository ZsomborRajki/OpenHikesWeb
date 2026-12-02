//
// Copies what the map needs of the iOS app's point table: the hiking points
// the web map draws, read out of OpenHikes/Tiles/Vector/VectorTilePoints.json
// (itself read out of OpenStreetMap Carto v6.1.0 by the app's
// Scripts/carto-points.sh), and their Carto icons, each written in its color.
//
//   node scripts/carto-points.ts [path to the OpenHikes repository]
//
// The repository defaults to ../OpenHikes beside this one. It writes
// src/lib/map/style/carto-points.json and static/map/icons/, and both are
// committed: the build never reads the iOS repository. The icons are Carto's,
// under CC0.
//

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const IOS = path.resolve(process.argv[2] ?? path.join(ROOT, '..', 'OpenHikes'));
const VECTOR = path.join(IOS, 'OpenHikes/Tiles/Vector');
const ICONS = path.join(ROOT, 'static/map/icons');

/** The points a hiker looks for, in the order the iOS app ranks them. */
const KINDS = [
	'peak',
	'volcano',
	'saddle',
	'alpine_hut',
	'wilderness_hut',
	'shelter',
	'spring',
	'drinking_water',
	'viewpoint',
	'cave_entrance',
	'camp_site',
	'picnic_site',
	'toilets',
	'parking',
	'station',
	'halt',
	'bus_stop',
	'castle',
	'monument',
	'wayside_cross',
	'wayside_shrine',
	'chalet',
	'hostel',
	'hotel',
	'restaurant',
	'cafe'
];

interface TableIcon {
	readonly asset?: string;
	readonly fill?: string;
	readonly width: number;
}

interface TableBand {
	readonly from: number;
	readonly to: number;
	readonly icons?: readonly TableIcon[];
	readonly text?: { readonly size: number; readonly fill: string };
}

interface TableEntry {
	readonly kind: string;
	readonly bands: readonly TableBand[];
	readonly elevation?: boolean;
	readonly detail?: unknown;
	readonly named?: unknown;
}

const table = JSON.parse(readFileSync(path.join(VECTOR, 'VectorTilePoints.json'), 'utf8')) as {
	entries: readonly TableEntry[];
};
const icons = new Map<string, { asset: string; fill: string }>();

/** The icon's id in the map, `<asset>--<RRGGBB>`, and its scale against its SVG. */
function iconOf(icon: TableIcon | undefined): { id: string; size: number } | undefined {
	if (icon?.asset === undefined || icon.fill === undefined) return undefined;
	const id = `${icon.asset}--${icon.fill.replace('#', '')}`;
	icons.set(id, { asset: icon.asset, fill: icon.fill });
	const svgWidth = Number(/<svg[^>]*\swidth="([\d.]+)/.exec(svgOf(icon.asset))?.[1] ?? 14);
	return { id, size: Math.round((icon.width / svgWidth) * 1000) / 1000 };
}

function svgOf(asset: string): string {
	return readFileSync(
		path.join(VECTOR, 'CartoIcons.xcassets', `${asset}.imageset`, `${asset}.svg`),
		'utf8'
	);
}

/** A template icon in one color: every fill but "none" becomes it, and the root takes it too. */
function tinted(svg: string, fill: string): string {
	return svg
		.replace(/fill="(?!none")[^"]*"/g, `fill="${fill}"`)
		.replace(/<svg\b/, `<svg fill="${fill}"`);
}

const points = table.entries
	.filter(
		(entry) => KINDS.includes(entry.kind) && entry.detail === undefined && entry.named === undefined
	)
	.map((entry) => ({
		kind: entry.kind,
		elevation: entry.elevation === true,
		bands: entry.bands.map((band) => ({
			from: band.from,
			to: band.to,
			icon: iconOf(band.icons?.[0]) ?? null,
			text: band.text === undefined ? null : { size: band.text.size, fill: band.text.fill }
		}))
	}));

writeFileSync(
	path.join(ROOT, 'src/lib/map/style/carto-points.json'),
	`${JSON.stringify({ source: 'OpenStreetMap Carto v6.1.0, via the OpenHikes iOS app', points })}\n`
);
rmSync(ICONS, { recursive: true, force: true });
mkdirSync(ICONS, { recursive: true });
for (const [id, { asset, fill }] of icons) {
	writeFileSync(path.join(ICONS, `${id}.svg`), tinted(svgOf(asset), fill));
}
