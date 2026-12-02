import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { lookUpHikeLink, type CloudKitConfiguration } from './cloudkit-lookup.ts';
import { cloudKitAnswering, cloudKitRecord } from './worker.fixtures.ts';

const CONFIGURATION: CloudKitConfiguration = {
	origin: 'https://api.apple-cloudkit.com',
	container: 'iCloud.tappium.com.OpenHikes',
	environment: 'development',
	token: 'a-token'
};
const ID = 'thumseeWalkFixture0001';

describe('lookUpHikeLink', () => {
	it('asks CloudKit for the one record, and only its document', async () => {
		const cloudKit = cloudKitAnswering(cloudKitRecord());

		await lookUpHikeLink(ID, CONFIGURATION, cloudKit);

		const [request] = cloudKit.asked;
		expect(request?.method).toBe('POST');
		expect(request?.url).toBe(
			'https://api.apple-cloudkit.com/database/1/iCloud.tappium.com.OpenHikes/development/public/records/lookup?ckAPIToken=a-token'
		);
		expect(await request?.json()).toEqual({
			records: [{ recordName: ID }],
			desiredKeys: ['document']
		});
	});

	it('gives the document a link holds', async () => {
		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKitAnswering(cloudKitRecord()))).toEqual({
			found: true,
			text: WALK_TEXT
		});
	});

	it('finds nothing where CloudKit has no record of that name', async () => {
		const cloudKit = cloudKitAnswering({
			records: [{ recordName: ID, reason: 'Record not found', serverErrorCode: 'NOT_FOUND' }]
		});

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toEqual({
			found: false,
			problem: 'notFound'
		});
	});

	it('finds nothing in a record of another type, whatever it holds', async () => {
		const cloudKit = cloudKitAnswering(cloudKitRecord(WALK_TEXT, 'CommunityHikeSubmission'));

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toEqual({
			found: false,
			problem: 'notFound'
		});
	});

	it('reads a link with no document as unreadable', async () => {
		const cloudKit = cloudKitAnswering({
			records: [{ recordName: ID, recordType: 'HikeLink', fields: {} }]
		});

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toEqual({
			found: false,
			problem: 'unreadable'
		});
	});

	it('waits as long as CloudKit asks when it is throttled', async () => {
		const cloudKit = cloudKitAnswering({ serverErrorCode: 'THROTTLED', retryAfter: 110.5 }, 503);

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toEqual({
			found: false,
			problem: 'unavailable',
			retryAfterSeconds: 111
		});
	});

	it('waits as long as the response’s header asks, when the body names no time', async () => {
		const cloudKit = cloudKitAnswering({ serverErrorCode: 'TRY_AGAIN_LATER' }, 429, {
			'retry-after': '45'
		});

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toMatchObject({
			retryAfterSeconds: 45
		});
	});

	it('reads any other failure of the record as unavailable', async () => {
		const cloudKit = cloudKitAnswering({
			records: [{ recordName: ID, serverErrorCode: 'ACCESS_DENIED' }]
		});

		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toEqual({
			found: false,
			problem: 'unavailable',
			retryAfterSeconds: 30
		});
	});

	it.each([
		['a refused token', cloudKitAnswering({ serverErrorCode: 'AUTHENTICATION_FAILED' }, 401)],
		['an answer that is not JSON', () => Promise.resolve(new Response('<html>'))],
		['a lookup that never arrived', () => Promise.reject(new TypeError('offline'))]
	])('reads %s as unavailable', async (_, cloudKit) => {
		expect(await lookUpHikeLink(ID, CONFIGURATION, cloudKit)).toMatchObject({
			found: false,
			problem: 'unavailable'
		});
	});

	it('asks nothing without a token, and nothing for a name that is no link', async () => {
		const cloudKit = cloudKitAnswering(cloudKitRecord());

		expect(await lookUpHikeLink(ID, { ...CONFIGURATION, token: '' }, cloudKit)).toMatchObject({
			problem: 'unavailable'
		});
		expect(
			await lookUpHikeLink('6F9619FF-8B86-D011-B42D-00C04FC964FF', CONFIGURATION, cloudKit)
		).toEqual({
			found: false,
			problem: 'notFound'
		});
		expect(cloudKit.asked).toEqual([]);
	});
});
