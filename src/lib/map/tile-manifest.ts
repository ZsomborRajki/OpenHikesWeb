//
// Which archives of the tile server the map draws from, read out of the
// server's manifest by the iOS app's own rule (VectorTileArchiveManifest.swift):
// the first basemap of the schema this style reads, and the first extras of a
// generation it knows. An earlier generation of the extras only lacks what
// later ones added, so it is drawn, and with none listed the basemap is drawn
// alone. A new build goes up under a new name and the manifest names it, so
// the web map moves to it without a deploy.
//

import type { TileArchives } from './style/openhikes-style.ts';

/** The manifest's own format. Another version may mean anything, so it names nothing. */
const MANIFEST_VERSION = 1;
/** The Protomaps basemap schema the style is written against. */
const BASEMAP_SCHEMA = 4;
/** The extras' generation the style reads: their layers, named as the basemap's are. */
const EXTRAS_GENERATION = 2;
/** The zooms a manifest may name, as the app takes them. */
const MAXIMUM_ZOOM = 30;
/**
 * An archive's name goes into every tile's URL, so it is held to what a name
 * can be: lowercase letters and digits in runs joined by single hyphens.
 */
const ARCHIVE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAXIMUM_NAME_LENGTH = 64;

/**
 * What a map starts from when the manifest cannot be read: the archives the
 * server named on 2026-12-02. The server prunes an archive within days of
 * replacing it, and answers its tiles with 410 from then on, so these go
 * stale with each refresh of the tiles, which is when to change them. The
 * map reads the manifest again on the first 410 (`maplibre-map-surface.ts`).
 */
export const DEFAULT_ARCHIVES: TileArchives = {
	basemap: { name: 'planet-20261201', maximumZoom: 15 },
	extras: { name: 'extras-20261201-11', minimumZoom: 4 }
};

type Entry = Readonly<Record<string, unknown>>;

/** The archives `manifest` names for this style, or `null` when it names no basemap it can draw. */
export function archivesIn(manifest: unknown): TileArchives | null {
	if (typeof manifest !== 'object' || manifest === null) return null;
	const { version, basemaps, extras } = manifest as Entry;
	if (version !== MANIFEST_VERSION) return null;
	const basemap = firstOf(basemaps, (entry) => entry.schema === BASEMAP_SCHEMA, 'maximumZoom');
	if (basemap === null) return null;
	const extra = firstOf(extras, (entry) => isKnownGeneration(entry.generation), 'minimumZoom');
	return {
		basemap: { name: basemap.name, maximumZoom: basemap.zoom },
		extras: extra === null ? null : { name: extra.name, minimumZoom: extra.zoom }
	};
}

/** The first entry of `list` the style can draw, by its name, its kind and the zoom under `zoomKey`. */
function firstOf(
	list: unknown,
	drawable: (entry: Entry) => boolean,
	zoomKey: string
): { name: string; zoom: number } | null {
	if (!Array.isArray(list)) return null;
	for (const entry of list as unknown[]) {
		if (typeof entry !== 'object' || entry === null) continue;
		const fields = entry as Entry;
		const { name } = fields;
		const zoom = fields[zoomKey];
		if (isArchiveName(name) && isZoom(zoom) && drawable(fields)) return { name, zoom };
	}
	return null;
}

function isArchiveName(name: unknown): name is string {
	return typeof name === 'string' && name.length <= MAXIMUM_NAME_LENGTH && ARCHIVE_NAME.test(name);
}

function isZoom(zoom: unknown): zoom is number {
	return Number.isInteger(zoom) && (zoom as number) >= 0 && (zoom as number) <= MAXIMUM_ZOOM;
}

function isKnownGeneration(generation: unknown): boolean {
	return (
		Number.isInteger(generation) &&
		(generation as number) >= 1 &&
		(generation as number) <= EXTRAS_GENERATION
	);
}
