import { isRepresentable, type Coordinate } from '#lib/general/geodesy.ts';
import { matchesWords, words } from '#lib/general/name-words.ts';

export interface LocalHike {
	readonly id: string;
	readonly name: string;
	readonly notes: string;
	readonly places: readonly string[];
}

export interface Place extends Coordinate {
	readonly kind?: string;
	readonly name: string;
}

interface Named extends Place {
	readonly kind: string;
	readonly id: string;
}

export interface Names {
	readonly trails: readonly (Named & { readonly relationId: number })[];
	readonly places: readonly Named[];
}

export type ReadNames = (
	q: string,
	center: Coordinate | undefined,
	signal: AbortSignal
) => Promise<Names | 'limited' | 'offline' | 'unavailable'>;

// A pasted map link or a compass bearing can contain letters as well
// as a precise location. Only decimal pairs can be drawn directly.
function geographic(text: string) {
	const input = text.normalize('NFKC');
	if (/(?:geo\s*:|:\/\/|\w+\.\w+\/)/i.test(input)) return true;
	if (!/\p{N}/u.test(input)) return false;
	return (
		/[°º′″]/u.test(text) ||
		/^[nsew]+$/i.test(input.replace(/\P{L}/gu, '')) ||
		/\d+[.,]\d+\s*(?:[nsew]\b|[,;/]\s*[+−-]?\d)/i.test(input)
	);
}

// Every prefix of a decimal coordinate must stay here, even when the
// reader pauses halfway through typing the first number.
export function classifyName(text: string, published?: boolean) {
	const q = text.trim();
	if (!q) return 'empty';
	if (q.length > 96) return 'long';
	if (!/\p{L}/u.test(q)) {
		// The title reader accepts even a single digit. Never treat a possible
		// coordinate prefix as an automatic query or send it to the place reader.
		if (published && /^\p{Nd}+$/u.test(q)) return { numeric: q };

		const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*,\s*([+-]?(?:\d+\.?\d*|\.\d+))$/.exec(q);
		if (!match) return 'incomplete';
		const point = { latitude: Number(match[1]), longitude: Number(match[2]) };
		return isRepresentable(point) ? { point } : 'outside';
	}

	// Compact trail numbers like E4 are also prefixes of coordinates.
	if (/^[nsew]\d+$/i.test(q)) return { explicit: q };
	if (geographic(q)) return 'incomplete';
	const parts = words(q);
	if (parts.length > 8) return 'long';
	return Array.from(parts.join('')).length < 2 ? 'short' : { q };
}

export function matchHikes(hikes: readonly LocalHike[], text: string): LocalHike[] {
	const parts = words(text);
	return hikes.filter(({ name, notes, places }) => matchesWords(parts, [name, notes, ...places]));
}

// A stop can be entered in degrees, minutes and seconds. Fail closed
// for unfinished bearings and mixed text containing a coordinate.
export function classifyStop(text: string) {
	const query = classifyName(text);
	const input = text.trim().normalize('NFKC').replaceAll('′', "'").replaceAll('″', '"');
	const pair =
		/^(\d+)°\s*(\d+)'\s*(\d+(?:\.\d+)?)\s*(?:"|'')\s*([NS])\s*,?\s*(\d+)°\s*(\d+)'\s*(\d+(?:\.\d+)?)\s*(?:"|'')\s*([EW])$/i.exec(
			input
		);
	if (pair) {
		const point = { latitude: degrees(pair, 1), longitude: degrees(pair, 5) };
		return isRepresentable(point) ? { point } : 'outside';
	}
	if (typeof query === 'object' && query.point) return query;
	if (
		/\p{N}/u.test(input) &&
		(/[.,;°'":/]/.test(input) ||
			/\p{N}\P{N}+\p{N}/u.test(input) ||
			/^(?:[nsew]|lat(?:itude)?|lon(?:gitude)?)\s*[-+−]?\d/i.test(input))
	)
		return 'incomplete';
	return query;
}
function degrees(pair: RegExpExecArray, start: number) {
	const minutes = Number(pair[start + 1]);
	const seconds = Number(pair[start + 2]);
	if (minutes >= 60 || seconds >= 60) return NaN;
	const sign = /[SW]/i.test(pair[start + 3] ?? '') ? -1 : 1;
	return sign * (Number(pair[start]) + minutes / 60 + seconds / 3600);
}
