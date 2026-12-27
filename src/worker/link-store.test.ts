import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { lookUpStoredLink, saveLink, stopLink } from './link-store.ts';
import { LINK_ID, MemoryBucket } from './worker.fixtures.ts';

describe('the links shared from Android', () => {
	it('are found by their id once saved', async () => {
		const bucket = new MemoryBucket();

		expect(await saveLink(LINK_ID, WALK_TEXT, bucket)).toBe('created');

		expect(await lookUpStoredLink(LINK_ID, bucket)).toEqual({ found: true, text: WALK_TEXT });
	});

	it('are missing before they are saved', async () => {
		expect(await lookUpStoredLink(LINK_ID, new MemoryBucket())).toEqual({
			found: false,
			problem: 'notFound'
		});
	});

	it('take the same save twice, for a phone that never heard the first answer', async () => {
		const bucket = new MemoryBucket();
		await saveLink(LINK_ID, WALK_TEXT, bucket);

		expect(await saveLink(LINK_ID, WALK_TEXT, bucket)).toBe('unchanged');
	});

	it('are never edited in place', async () => {
		const bucket = new MemoryBucket();
		await saveLink(LINK_ID, WALK_TEXT, bucket);

		expect(await saveLink(LINK_ID, '{}', bucket)).toBe('taken');
		expect(bucket.objects.get(LINK_ID)).toBe(WALK_TEXT);
	});

	it('keep nothing of a hike once stopped', async () => {
		const bucket = new MemoryBucket();
		await saveLink(LINK_ID, WALK_TEXT, bucket);

		await stopLink(LINK_ID, bucket);

		expect(bucket.objects.get(LINK_ID)).toBe('');
		expect(await lookUpStoredLink(LINK_ID, bucket)).toEqual({ found: false, problem: 'notFound' });
	});

	it('stay stopped when the save arrives after the stop', async () => {
		const bucket = new MemoryBucket();
		await stopLink(LINK_ID, bucket);

		expect(await saveLink(LINK_ID, WALK_TEXT, bucket)).toBe('stopped');
		expect(await lookUpStoredLink(LINK_ID, bucket)).toEqual({ found: false, problem: 'notFound' });
	});

	it('are unavailable, not missing, while the bucket is out of reach', async () => {
		const bucket = new MemoryBucket();
		bucket.isOutOfReach = true;

		expect(await lookUpStoredLink(LINK_ID, bucket)).toEqual({
			found: false,
			problem: 'unavailable',
			retryAfterSeconds: 30
		});
	});
});
