import { isRepresentable, type Coordinate } from '#lib/general/geodesy.ts';
import { words } from '#lib/general/name-words.ts';

export interface LocalHike {
	readonly id: string;
	readonly name: string;
	readonly notes: string;
	readonly places: readonly string[];
}

export interface Place extends Coordinate {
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
export function classifyName(text: string) {
	const q = text.trim();
	if (!q) return 'empty';
	if (q.length > 96) return 'long';
	if (!/\p{L}/u.test(q)) {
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
	if (!parts.length) return [];
	return hikes.filter(({ name, notes, places }) => {
		const terms = words([name, notes, ...places].join(' '));
		return parts.every((prefix) => terms.some((term) => term.startsWith(prefix)));
	});
}
