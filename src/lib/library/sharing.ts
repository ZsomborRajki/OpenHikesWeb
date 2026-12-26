import { anchors, publicLine } from './public-line.ts';
import { trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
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
	stop(owner: string, id: string): Promise<Result<void>>;
	subscribe(listener: () => void): () => void;
}

function optional(raw: string | null) {
	return trimmedAsTheAppTrims(raw ?? '') || null;
}

export function publication(
	hike: LibraryHike,
	options: { notes: boolean; times: boolean; credit: string }
) {
	const { title, date, kind, recorded, tint, figures } = hike;
	const { times, notes, credit } = options;
	const places = hike.places.map(({ latitude, longitude, name, kind, note }) => ({
		latitude,
		longitude,
		name,
		kind,
		note: notes ? optional(note) : null
	}));
	const header = {
		format: 'openhikes.share',
		version: 1,
		title,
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
