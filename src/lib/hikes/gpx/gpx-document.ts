//
// A GPX file's elements read in document order, as the iOS app's importer
// reads them (GPXImport.swift, its `DocumentParser`): each `<trk>`'s and
// `<rte>`'s runs of points, the loose `<wpt>`s, and the words the file and
// each container carry. Nothing is judged here; `gpx-reader.ts` decides what
// becomes a line.
//
// The tree is handed in already parsed, as `XmlElement`: the shape a
// browser's DOM element has, so the page hands in what its DOMParser built
// and a suite hands in plain objects. The file's own elements are those in
// its root's namespace, whatever GPX version that is; an element of another
// namespace, an exporter's extension, is skipped with all it holds, so a
// Garmin `<…:trkpt>` inside one never becomes a point of the track.
//
// The app's tolerances are kept: a `<trkpt>` outside any `<trkseg>` still
// belongs to its track, and a `<trk>` opened inside another ends the outer
// one's run there.
//

/** One element of a parsed XML document: what the reader asks of a DOM element. */
export interface XmlElement {
	readonly localName: string;
	readonly namespaceURI: string | null;
	readonly children: Iterable<XmlElement>;
	readonly textContent: string | null;
	getAttribute(name: string): string | null;
}

/** A point of the file, before it is judged. */
export interface ParsedPoint {
	readonly latitude: number | null;
	readonly longitude: number | null;
	readonly elevation: number | null;
	/** The `<time>` as written, read later. */
	readonly time: string | null;
	/** A waypoint's `<name>`, `<sym>` and `<desc>`; a track's points never ask. */
	readonly name: string | null;
	readonly symbol: string | null;
	readonly note: string | null;
}

/** One run of points the file kept together: a `<trkseg>`, or a `<rte>`. */
export interface ParsedSegment {
	/** Which `<trk>` or `<rte>` the run came from. */
	readonly container: number;
	readonly points: ParsedPoint[];
}

/** A container's own `<name>`, `<desc>` and `<cmt>`. */
export interface ContainerWords {
	name?: string;
	description?: string;
	comment?: string;
}

export interface ParsedDocument {
	readonly metadata: { name?: string; description?: string };
	readonly trackWords: Map<number, ContainerWords>;
	readonly routeWords: Map<number, ContainerWords>;
	readonly trackSegments: ParsedSegment[];
	readonly routeSegments: ParsedSegment[];
	readonly waypoints: ParsedPoint[];
}

/** Why a document was given up on: more points than a file may hold. */
export type DocumentRead =
	| { readonly ok: true; readonly document: ParsedDocument }
	| { readonly ok: false; readonly problem: 'tooLarge' };

const POINT_KINDS = { trkpt: 'track', rtept: 'route', wpt: 'waypoint' } as const;
/** The elements whose text the reader reads. */
const WORDS: ReadonlySet<string> = new Set(['ele', 'time', 'name', 'sym', 'desc', 'cmt']);
type PointKind = (typeof POINT_KINDS)[keyof typeof POINT_KINDS];

interface PendingPoint {
	readonly kind: PointKind;
	readonly element: XmlElement;
	value: ParsedPoint;
}

/** Every element under `root` in the file's namespace, as it starts and as it ends. */
function* walk(
	root: XmlElement
): Generator<{ readonly element: XmlElement; readonly isEnd: boolean }> {
	const namespace = root.namespaceURI;
	const stack: { readonly element: XmlElement; readonly children: Iterator<XmlElement> }[] = [];
	yield { element: root, isEnd: false };
	stack.push({ element: root, children: root.children[Symbol.iterator]() });
	for (let top = stack.at(-1); top !== undefined; top = stack.at(-1)) {
		const next = top.children.next();
		if (next.done === true) {
			stack.pop();
			yield { element: top.element, isEnd: true };
		} else if (next.value.namespaceURI === namespace) {
			yield { element: next.value, isEnd: false };
			stack.push({ element: next.value, children: next.value.children[Symbol.iterator]() });
		}
	}
}

/**
 * The document under `root`, read as the app reads it. Given up on once it
 * has more than `maximumPoints` points of all three kinds together.
 */
export function parsedDocument(root: XmlElement, maximumPoints: number): DocumentRead {
	const reader = new DocumentReader();
	const path: XmlElement[] = [];
	for (const { element, isEnd } of walk(root)) {
		if (isEnd) {
			path.pop();
			reader.end(element, path.at(-1));
			if (reader.pointCount > maximumPoints) return { ok: false, problem: 'tooLarge' };
		} else {
			reader.start(element);
			if (reader.tooManyTracks) return { ok: false, problem: 'tooLarge' };
			path.push(element);
		}
	}
	return { ok: true, document: reader.document };
}

/** The app's `DocumentParser`, fed the walk's starts and ends. */
export class DocumentReader {
	readonly document: ParsedDocument = {
		metadata: {},
		trackWords: new Map(),
		routeWords: new Map(),
		trackSegments: [],
		routeSegments: [],
		waypoints: []
	};
	pointCount = 0;
	// GPXImport+Limits.swift caps lines at 50. Count source containers
	// before allocating a report for every empty or invalid one.
	get tooManyTracks() {
		return this.document.trackWords.size + this.document.routeWords.size > 50;
	}
	#track = -1;
	#route = -1;
	#hasOpenTrackSegment = false;
	#hasOpenRouteSegment = false;
	#pending: PendingPoint | null = null;

	start(element: XmlElement): void {
		switch (element.localName) {
			case 'trk':
				this.#track += 1;
				this.document.trackWords.set(this.#track, {});
				this.#hasOpenTrackSegment = false;
				break;
			case 'trkseg':
				this.#openTrackSegment();
				break;
			case 'rte':
				this.#route += 1;
				this.document.routeWords.set(this.#route, {});
				this.#openRouteSegment();
				break;
			case 'trkpt':
			case 'rtept':
			case 'wpt':
				this.#pending = { kind: POINT_KINDS[element.localName], element, value: pointAt(element) };
				break;
		}
	}

	end(element: XmlElement, parent: XmlElement | undefined): void {
		const name = element.localName;
		if (name in POINT_KINDS) this.#finishPoint(element);
		if (name === 'trkseg' || name === 'trk') this.#hasOpenTrackSegment = false;
		if (name === 'rte') this.#hasOpenRouteSegment = false;
		// Only a word's text is read: a container's is every word inside it.
		if (!WORDS.has(name)) return;
		const value = (element.textContent ?? '').trim();
		const pending = this.#pending;
		if (pending !== null && parent === pending.element) describePoint(pending, name, value);
		else this.#applyWord(name, value, parent?.localName);
	}

	/** The file's `<metadata>` words, and a `<trk>`'s or `<rte>`'s own. */
	#applyWord(name: string, value: string, parent: string | undefined): void {
		const { metadata } = this.document;
		if (parent === 'metadata' && name === 'name') metadata.name = value;
		else if (parent === 'metadata' && name === 'desc') metadata.description = value;
		else if (parent === 'trk' && this.#track >= 0)
			wordInto(this.document.trackWords, this.#track, name, value);
		else if (parent === 'rte' && this.#route >= 0)
			wordInto(this.document.routeWords, this.#route, name, value);
	}

	#finishPoint(element: XmlElement): void {
		const pending = this.#pending;
		if (pending?.element !== element) return;
		this.#pending = null;
		this.pointCount += 1;
		if (pending.kind === 'waypoint') {
			this.document.waypoints.push(pending.value);
		} else if (pending.kind === 'track') {
			if (!this.#hasOpenTrackSegment) this.#openTrackSegment();
			this.document.trackSegments.at(-1)?.points.push(pending.value);
		} else {
			if (!this.#hasOpenRouteSegment) this.#openRouteSegment();
			this.document.routeSegments.at(-1)?.points.push(pending.value);
		}
	}

	#openTrackSegment(): void {
		this.document.trackSegments.push({ container: Math.max(this.#track, 0), points: [] });
		this.#hasOpenTrackSegment = true;
	}

	#openRouteSegment(): void {
		this.document.routeSegments.push({ container: Math.max(this.#route, 0), points: [] });
		this.#hasOpenRouteSegment = true;
	}
}

/** A point's own `<ele>` and `<time>`, and a waypoint's `<name>`, `<sym>` and `<desc>`, into `pending`. */
function describePoint(pending: PendingPoint, name: string, value: string): void {
	const isWaypoint = pending.kind === 'waypoint';
	if (name === 'ele') pending.value = { ...pending.value, elevation: numberIn(value) };
	else if (name === 'time') pending.value = { ...pending.value, time: value };
	else if (isWaypoint && name === 'name') pending.value = { ...pending.value, name: value };
	else if (isWaypoint && name === 'sym') pending.value = { ...pending.value, symbol: value };
	else if (isWaypoint && name === 'desc') pending.value = { ...pending.value, note: value };
}

function wordInto(
	words: Map<number, ContainerWords>,
	container: number,
	name: string,
	value: string
): void {
	const entry = words.get(container) ?? {};
	if (name === 'name') entry.name = value;
	else if (name === 'desc') entry.description = value;
	else if (name === 'cmt') entry.comment = value;
	else return;
	words.set(container, entry);
}

function pointAt(element: XmlElement): ParsedPoint {
	return {
		latitude: numberIn(element.getAttribute('lat')),
		longitude: numberIn(element.getAttribute('lon')),
		elevation: null,
		time: null,
		name: null,
		symbol: null,
		note: null
	};
}

/** A decimal number as GPX writes one, or `null` for anything else: blank text is no number, though `Number('')` is 0. */
function numberIn(text: string | null): number | null {
	if (text === null || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return null;
	const value = Number(text);
	return Number.isFinite(value) ? value : null;
}
