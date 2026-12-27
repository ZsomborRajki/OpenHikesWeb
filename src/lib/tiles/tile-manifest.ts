//
// What the OpenHikes tile server holds, read out of its manifest by the iOS
// app's own rules.
//
// The map's archives (VectorTileArchiveManifest.swift): the first basemap of
// the schema the style reads, and the first extras of a generation it knows.
// An earlier generation of the extras only lacks what later ones added, so it
// is drawn, and with none listed the basemap is drawn alone.
//
// The squares' archives (SquareArchiveServer.swift:86-109): under a list of
// its own for each set, the first archive of the set's generation and zoom,
// named as the set's archives are (SquareArchive.swift:117-124). A set this
// build reads in no archive the manifest lists is a set it cannot read.
//
// A new build goes up under a new name and the manifest names it, so the site
// moves to it without a deploy.
//

/** The tile server, with no slash at the end. The page's policy in `vite.config.ts` names it too. */
export const TILE_SERVER = 'https://tiles.openhikes.app';
/** The Standard raster layer, requested only for the OSM Carto choice. */
export const CARTO_SERVER = 'https://tile.openstreetmap.org';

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
 * The sets of pre-built squares this build reads, each with the generation of
 * the files its tiles hold and the zoom they are at: the trail graph, one
 * slippy-map tile of zoom 12 a region (RoutingGraphArchive.swift:50-55,
 * TrailGraphSquareGrid.swift:97-103), the heights, an eighth of a degree
 * a square, filed at zoom 12 by column and row (ElevationSquareGrid.swift:75,
 * SquareArchive.swift:221-240), and waymarked day hikes by column and row
 * at zoom 11 (TrailCellGrid.swift, SquareArchive.swift). The manifest lists
 * each set's archives under the set's own name.
 */
const SQUARE_SETS = [
	{ set: 'routing', generation: 1, zoom: 12 },
	{ set: 'elevation', generation: 1, zoom: 12 },
	// SquareArchive.swift advertises only the deepest of the four route levels.
	{ set: 'routes', generation: 1, zoom: 11 },
	// PlaceSquareGrid.swift and SquareArchive.swift file whole degrees at zoom 9.
	{ set: 'places', generation: 1, zoom: 9 },
	{ set: 'trails', generation: 1, zoom: 11 }
] as const;

/** A set of pre-built squares on the tile server. */
export type SquareSet = (typeof SQUARE_SETS)[number]['set'];

const SQUARE_ZOOMS: ReadonlyMap<SquareSet, number> = new Map(
	SQUARE_SETS.map(({ set, zoom }) => [set, zoom])
);

/** The archives to draw the map from, by the names and zooms the manifest gives them. */
export interface TileArchives {
	readonly basemap: { readonly name: string; readonly maximumZoom: number };
	/** `null` where the manifest lists none the style can read: the basemap is drawn alone. */
	readonly extras: { readonly name: string; readonly minimumZoom: number } | null;
}

/** The squares' part of a manifest: which archive of each set this build reads. */
export interface SquareListing {
	/** Raised by every publish, so that of two listings the newer is known. */
	readonly revision: number;
	/** The archive of each set this build reads. A set with none is not here. */
	readonly archives: ReadonlyMap<SquareSet, string>;
}

/** One tile of a square archive: the zoom, column and row it is filed under. */
export interface SquareTile {
	readonly zoom: number;
	readonly x: number;
	readonly y: number;
}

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
	if (!isEntry(manifest)) return null;
	const { version, basemaps, extras } = manifest;
	if (version !== MANIFEST_VERSION) return null;
	const basemap = firstOf(basemaps, (entry) => entry.schema === BASEMAP_SCHEMA, 'maximumZoom');
	if (basemap === null) return null;
	const extra = firstOf(extras, (entry) => isKnownGeneration(entry.generation), 'minimumZoom');
	return {
		basemap: { name: basemap.name, maximumZoom: basemap.zoom },
		extras: extra === null ? null : { name: extra.name, minimumZoom: extra.zoom }
	};
}

/**
 * The squares' archives `manifest` names, or `null` for a manifest with no
 * revision, which the app does not read as one. A manifest of another
 * version is a newer one that names no archive this build reads.
 */
export function squareListingIn(manifest: unknown): SquareListing | null {
	if (!isEntry(manifest) || !Number.isInteger(manifest.revision)) return null;
	const archives = new Map<SquareSet, string>();
	if (manifest.version === MANIFEST_VERSION) {
		for (const { set, generation, zoom } of SQUARE_SETS) {
			const archive = firstOf(
				manifest[set],
				(entry, name) =>
					entry.generation === generation && entry.zoom === zoom && name.split('-')[0] === set,
				'zoom'
			);
			if (archive !== null) archives.set(set, archive.name);
		}
	}
	return { revision: manifest.revision as number, archives };
}

/**
 * Where `tile` of set `set` is under the server's root, in the archive
 * `listing` names: `routing-20261201-11/12/2195/1428.bin`. `null` when the
 * listing names no archive of the set, or the tile is none of the set's.
 */
export function squarePath(
	listing: SquareListing,
	set: SquareSet,
	tile: SquareTile
): string | null {
	const archive = listing.archives.get(set);
	if (archive === undefined || !isTileOf(set, tile)) return null;
	return `${archive}/${String(tile.zoom)}/${String(tile.x)}/${String(tile.y)}.bin`;
}

function isTileOf(set: SquareSet, { zoom, x, y }: SquareTile): boolean {
	const side = 2 ** zoom;
	return (
		(set === 'routes' ? [7, 9, 10, 11].includes(zoom) : SQUARE_ZOOMS.get(set) === zoom) &&
		Number.isInteger(x) &&
		Number.isInteger(y) &&
		x >= 0 &&
		y >= 0 &&
		x < side &&
		y < side
	);
}

/** The first entry of `list` that is wanted, by its name, the zoom under `zoomKey` and `wanted`. */
function firstOf(
	list: unknown,
	wanted: (entry: Entry, name: string) => boolean,
	zoomKey: string
): { name: string; zoom: number } | null {
	if (!Array.isArray(list)) return null;
	for (const entry of list as unknown[]) {
		if (!isEntry(entry)) continue;
		const { name } = entry;
		const zoom = entry[zoomKey];
		if (isArchiveName(name) && isZoom(zoom) && wanted(entry, name)) return { name, zoom };
	}
	return null;
}

function isEntry(value: unknown): value is Entry {
	return typeof value === 'object' && value !== null;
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
