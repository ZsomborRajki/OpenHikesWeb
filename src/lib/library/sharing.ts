import { anchors, publicLine } from './public-line.ts';
import {
	fitsTextBytes,
	boundedText,
	TITLE_CHARACTERS,
	trimmedAsTheAppTrims
} from '#lib/general/bounded-text.ts';
import { encodeLine, MAXIMUM_POINTS } from '#lib/hikes/share-line.ts';
import { parseShareDocument, MAXIMUM_DOCUMENT_BYTES } from '#lib/hikes/share-document.ts';
import type { LibraryHike, Result, Version } from './hike-library.ts';

export interface Published {
	readonly id: string;
	readonly state: 'pending' | 'published' | 'stopping' | 'restored';
}
export interface Sharing {
	code(address: string): string;
	url(id: string): string;
	links(owner: string): Promise<Result<Published[]>>;
	publish(row: Version, body: string): Promise<Result<string>>;
	confirm(row: Version, id: string): Promise<Result<string>>;
	stop(owner: string, id: string): Promise<Result<void>>;
	subscribe(listener: () => void): () => void;
}

function optional(raw: string | null) {
	return trimmedAsTheAppTrims(raw ?? '') || null;
}

interface Choices {
	readonly notes: boolean;
	readonly times: boolean;
	readonly credit: string;
}
export type ShareTextProblem = 'title' | 'name' | 'credit' | 'notes' | 'note';

// Kotlin trims the four information separators as well. Refuse those
// edges instead of silently publishing text that would change on receipt.
function separator(code: number) {
	return code >= 0x1c && code <= 0x1f;
}
function fitsReceiver(raw: string | null, characters: number) {
	const text = optional(raw);
	if (text === null) return true;
	if (separator(text.charCodeAt(0)) || separator(text.charCodeAt(text.length - 1))) return false;
	// Check bytes before calling boundedText so its clipping loop never runs.
	return fitsTextBytes(text, characters) && boundedText(text, characters) === text;
}

// Android SharedHikeDocument applies TextBound.CREDIT, TextBound.NOTES
// and its place-note bound in addition to the v1 grapheme limits.
export function shareTextProblem(hike: LibraryHike, options: Choices): ShareTextProblem | null {
	if (!fitsReceiver(hike.title, TITLE_CHARACTERS)) return 'title';
	if (!fitsReceiver(options.credit, 64)) return 'credit';
	if (options.notes && !fitsReceiver(hike.notes, 4096)) return 'notes';
	for (const place of hike.places) {
		if (!fitsReceiver(place.name, TITLE_CHARACTERS)) return 'name';
		if (options.notes && !fitsReceiver(place.note, 1024)) return 'note';
	}
	return null;
}

export function publication(hike: LibraryHike, options: Choices) {
	if (shareTextProblem(hike, options)) return null;
	const { title, date, kind, recorded, tint, figures } = hike;
	const { times, notes, credit } = options;
	const places = hike.places.map(({ latitude, longitude, name, kind, note }) => ({
		latitude,
		longitude,
		name: trimmedAsTheAppTrims(name),
		kind,
		note: notes ? optional(note) : null
	}));
	const header = {
		format: 'openhikes.share',
		version: 1,
		title: trimmedAsTheAppTrims(title),
		date,
		kind,
		recorded,
		tint,
		sharedBy: optional(credit),
		notes: notes ? optional(hike.notes) : null,
		places,
		figures: times ? figures : { ...figures, durationSeconds: null, movingSeconds: null }
	};

	const route = publicLine(hike.route, times && kind === 'walk');
	if (route.some((p) => !Number.isSafeInteger(p.seconds ?? 0))) return null;
	const required = anchors(route);
	for (let step = 1; step < route.length * 2; step *= 2) {
		const line = route.filter((_, i) => i % step === 0 || required.has(i));
		if (line.length > MAXIMUM_POINTS) continue;
		const json = JSON.stringify({ ...header, line: encodeLine(line) });
		if (new TextEncoder().encode(json).length > MAXIMUM_DOCUMENT_BYTES) continue;
		const result = parseShareDocument(json);
		return result.ok ? JSON.stringify(result.document) : null;
	}
	return null;
}
