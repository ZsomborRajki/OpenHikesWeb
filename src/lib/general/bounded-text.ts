//
// Text that came from somewhere other than this page, held to the bounds the
// iOS app holds it to (BoundedText.swift): trimmed as Swift trims, and cut on
// a character a reader sees, so a name from OpenStreetMap or a title typed
// into a field is the name the app would keep.
//

/**
 * What the app trims off a text before it measures it: Swift's
 * `.whitespacesAndNewlines`, which is Unicode's separators (`Z*`), U+0009
 * to U+000D and U+0085. Not JavaScript's `trim()`, which also takes U+FEFF:
 * a name the app sent as a lone byte-order mark would come to nothing here
 * and fail its "1 character at least".
 */
const APP_WHITESPACE = /^[\p{Z}\t\n\v\f\r\u0085]+|[\p{Z}\t\n\v\f\r\u0085]+$/gu;

/** The most characters a title holds: a hike's, a stop's name (TextBound.title). */
export const TITLE_CHARACTERS = 128;
/** The app's byte budget for a bound: four bytes of UTF-8 a character (BoundedText.swift:47). */
const UTF8_BYTES_PER_CHARACTER = 4;

const UTF8 = new TextEncoder();

// A share must fail rather than shorten the sender’s text. Check the
// trimmed field once, before the document reader counts its graphemes.
export function fitsTextBytes(text: string | null, characters: number): boolean {
	if (text === null) return true;
	const budget = characters * UTF8_BYTES_PER_CHARACTER;
	return text.length <= budget && UTF8.encode(text).length <= budget;
}

/** `text` with what the app trims off either end taken off. */
export function trimmedAsTheAppTrims(text: string): string {
	return text.replace(APP_WHITESPACE, '');
}

/**
 * `raw` as a title the app would keep: trimmed, cut to 128 characters, and
 * `null` when nothing is left (BoundedText.bounded(_:to: .title)).
 */
export function boundedTitle(raw: string | null | undefined): string | null {
	return boundedText(raw, TITLE_CHARACTERS);
}

/**
 * `raw` held to `characters` characters as the app holds a text
 * (BoundedText.bounded(_:to:)): trimmed, cut, and `null` when nothing is
 * left. The cut lands between two characters a reader sees, so a flag is
 * never halved, and the app's byte budget of four bytes a character holds.
 */
export function boundedText(raw: string | null | undefined, characters: number): string | null {
	const trimmed = trimmedAsTheAppTrims(raw ?? '');
	if (trimmed === '') return null;
	// Every UTF-16 unit accounts for at most one grapheme and three UTF-8
	// bytes. Most trail names and credits already fit both limits.
	if (trimmed.length <= characters) return trimmed;
	const kept: string[] = [];
	for (const { segment } of new Intl.Segmenter().segment(trimmed)) {
		if (kept.length === characters) break;
		kept.push(segment);
	}
	while (UTF8.encode(kept.join('')).length > characters * UTF8_BYTES_PER_CHARACTER) {
		kept.pop();
	}
	const bounded = trimmedAsTheAppTrims(kept.join(''));
	return bounded === '' ? null : bounded;
}
