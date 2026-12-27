import { describe, expect, it } from 'vitest';
import type { Lookup } from './cloudkit-lookup.ts';
import { lookingIn } from './link-lookup.ts';
import { LINK_ID } from './worker.fixtures.ts';

const ANDROID: Lookup = { found: true, text: 'from Android' };
const IOS: Lookup = { found: true, text: 'from iOS' };
const MISSING: Lookup = { found: false, problem: 'notFound' };
const UNREADABLE: Lookup = { found: false, problem: 'unreadable' };
const BUCKET_DOWN: Lookup = { found: false, problem: 'unavailable', retryAfterSeconds: 30 };
const CLOUDKIT_DOWN: Lookup = { found: false, problem: 'unavailable', retryAfterSeconds: 7 };

/** What a link reads as with each place answering as given, and which places were asked. */
async function lookUp(stored: Lookup, cloudKit: Lookup) {
	const asked: string[] = [];
	const answering = (name: string, lookup: Lookup) => (id: string) => {
		asked.push(`${name} ${id}`);
		return Promise.resolve(lookup);
	};
	const answer = await lookingIn(
		answering('bucket', stored),
		answering('CloudKit', cloudKit)
	)(LINK_ID);
	return { answer, asked };
}

describe('looking a link up', () => {
	it('finds a hike shared from Android without asking CloudKit', async () => {
		expect(await lookUp(ANDROID, IOS)).toEqual({ answer: ANDROID, asked: [`bucket ${LINK_ID}`] });
	});

	it.each<[string, Lookup, Lookup, Lookup]>([
		['finds a hike shared from iOS', MISSING, IOS, IOS],
		['finds a hike shared from iOS with the bucket out of reach', BUCKET_DOWN, IOS, IOS],
		['says a link is missing when both places do', MISSING, MISSING, MISSING],
		['says CloudKit is out of reach', MISSING, CLOUDKIT_DOWN, CLOUDKIT_DOWN],
		['never calls a link missing with the bucket out of reach', BUCKET_DOWN, MISSING, BUCKET_DOWN],
		['says a record is unreadable', MISSING, UNREADABLE, UNREADABLE]
	])('%s', async (_, stored, cloudKit, expected) => {
		expect((await lookUp(stored, cloudKit)).answer).toEqual(expected);
	});
});
