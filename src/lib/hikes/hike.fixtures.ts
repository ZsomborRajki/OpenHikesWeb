import { readFileSync } from 'node:fs';
import { parseShareDocument, type SharedHike } from './share-document.ts';

function golden(name: string): string {
	return readFileSync(new URL(`./fixtures/${name}.share.json`, import.meta.url), 'utf8');
}

/** The golden walk, as its text: the Thumsee Loop, recorded, with a pause and two places. */
export const WALK_TEXT = golden('thumsee-walk');
/** The golden trail, as its text: drawn, with no times, and one place. */
export const TRAIL_TEXT = golden('drawn-trail');

/** Two link ids for the golden documents. */
export const WALK_ID = 'thumseeWalkFixture0001';
export const TRAIL_ID = 'drawnTrailFixture00001';

/** A document's JSON as a plain object, fresh each time, for a suite to change. */
export function documentFrom(text: string): Record<string, unknown> {
	return JSON.parse(text) as Record<string, unknown>;
}

/** A golden document read as the viewer reads it, with `overrides` laid over. */
export function aHike(overrides: Partial<SharedHike> = {}, text: string = WALK_TEXT): SharedHike {
	const read = parseShareDocument(text);
	if (!read.ok) throw new Error(`A golden document is unreadable: ${read.reason}`);
	return { ...read.hike, ...overrides };
}
