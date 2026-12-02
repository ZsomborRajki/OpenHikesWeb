//
// Which archives of the tile server the map draws from, read out of the
// server's manifest by the iOS app's own rule (VectorTileArchives.swift):
// the first basemap of the schema this style reads, and the first extras of
// the generation it reads. A new build goes up under a new name and the
// manifest names it, so the web map moves to it without a deploy.
//

import type { TileArchives } from './style/openhikes-style.ts';

/** The Protomaps basemap schema the style is written against. */
const BASEMAP_SCHEMA = 4;
/** The extras' generation the style reads: their layers, named as the basemap's are. */
const EXTRAS_GENERATION = 2;
/** An archive's name goes into every tile's URL, so it is held to what a name can be. */
const ARCHIVE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * What a map starts from when the manifest cannot be read: the archives the
 * server named on 2026-12-02. The server prunes an archive within days of
 * replacing it, and answers its tiles with 410 from then on, so these go
 * stale with each refresh of the tiles, which is when to change them. The
 * map reads the manifest again on the first 410 (`maplibre-map-surface.ts`).
 */
export const DEFAULT_ARCHIVES: TileArchives = {
	basemap: 'planet-20261201',
	extras: 'extras-20261201-11'
};

/** The archives `manifest` names for this style, or `null` when it names none it can draw. */
export function archivesIn(manifest: unknown): TileArchives | null {
	if (typeof manifest !== 'object' || manifest === null) return null;
	const { basemaps, extras } = manifest as Readonly<Record<string, unknown>>;
	const basemap = firstName(basemaps, (entry) => entry.schema === BASEMAP_SCHEMA);
	const extra = firstName(extras, (entry) => entry.generation === EXTRAS_GENERATION);
	return basemap === null || extra === null ? null : { basemap, extras: extra };
}

function firstName(
	list: unknown,
	readable: (entry: Readonly<Record<string, unknown>>) => boolean
): string | null {
	if (!Array.isArray(list)) return null;
	for (const entry of list as unknown[]) {
		if (typeof entry !== 'object' || entry === null) continue;
		const fields = entry as Readonly<Record<string, unknown>>;
		const { name } = fields;
		if (typeof name === 'string' && ARCHIVE_NAME.test(name) && readable(fields)) return name;
	}
	return null;
}
