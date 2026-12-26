import { describe, expect, it } from 'vitest';
import { isLinkId } from '#lib/hikes/share-document.ts';
import { linkIdOf } from '#lib/hikes/link-id.ts';
import { linkKeyOf } from './link-key.ts';
import { LINK_ID, LINK_KEY, sha256 } from './worker.fixtures.ts';

const bearing = (authorization: string) => linkKeyOf(new Headers({ authorization }));

describe('a link’s key', () => {
	it('opens the one id the Android app derives from it', async () => {
		expect(await linkIdOf(LINK_KEY, sha256)).toBe(LINK_ID);
		expect(await linkIdOf('00'.repeat(32), sha256)).toBe('o4u6IEc9ouO8UEWEeefQoP');
	});

	it('opens an id that can be a link, whatever its hash', async () => {
		const zeros = () => Promise.resolve(new ArrayBuffer(32));

		expect(isLinkId(await linkIdOf(LINK_KEY, sha256))).toBe(true);
		expect(await linkIdOf(LINK_KEY, zeros)).toBe('0'.repeat(22));
	});

	it('is read from a request that bears one', () => {
		expect(bearing(`Bearer ${LINK_KEY}`)).toBe(LINK_KEY);
	});

	it.each([
		['no authorization', ''],
		['another scheme', `Basic ${LINK_KEY}`],
		['a key cut short', `Bearer ${LINK_KEY.slice(1)}`],
		['a key in capitals', `Bearer ${LINK_KEY.toUpperCase()}`]
	])('is not read from %s', (_, authorization) => {
		expect(bearing(authorization)).toBeNull();
	});
});
