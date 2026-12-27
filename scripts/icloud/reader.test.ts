import { describe, it, expect, vi } from 'vitest';
import { readLibrary, type Database } from './reader.ts';

const line = JSON.stringify([
	{ latitude: 0, longitude: 0 },
	{ latitude: -1, longitude: 2 }
]);
function hike(i: number, field: object = { CD_route: { value: btoa(line) } }) {
	return {
		recordName: 'secret' + String(i),
		recordType: 'CD_Hike',
		fields: { CD_distanceMeters: { value: 10 }, ...field }
	};
}
function page(records: ReturnType<typeof hike>[], marker: string | null = null) {
	return { records, hasErrors: false, moreComing: !!marker, continuationMarker: marker };
}
function setup() {
	const zoneID = { zoneName: 'secret' };
	const fetchAllRecordZones = vi
		.fn<Database['fetchAllRecordZones']>()
		.mockResolvedValue({ hasErrors: false, zones: [{ zoneID }] });
	const performQuery = vi.fn<Database['performQuery']>();
	const request = vi.fn<typeof fetch>();
	const { signal } = new AbortController();
	let tick = 0;
	const run = () =>
		readLibrary({
			signal,
			database: { fetchAllRecordZones, performQuery },
			request,
			now: () => (tick += 10)
		});
	return { signal, run, zoneID, request, performQuery, fetchAllRecordZones };
}
function asset(downloadURL = 'https://assets.icloud.com/${f}?secret') {
	return { CD_route_ckAsset: { value: { downloadURL } } };
}

describe('Development private library', () => {
	it('decodes the local SwiftData sample with omitted and populated optionals inline and as an asset', async () => {
		const { run, performQuery, request } = setup();
		// Preserve the original ZROUTE bytes. See the offline check in README.md.
		const sample =
			'[{"longitude":0,"latitude":0},{"motion":"nonPedestrian","timestamp":12345.5,"longitude":2,"provenance":"inferred","elevation":3.25,"boundary":"paused","latitude":-1}]';
		const bytes = new TextEncoder().encode(sample);
		expect(bytes.byteLength).toBe(166);
		performQuery.mockResolvedValue(
			page([hike(1, { CD_route: { value: btoa(sample) } }), hike(2, asset())])
		);
		request.mockResolvedValue(new Response(bytes));
		expect(await run()).toMatchObject({
			zonesRead: 1,
			hikes: 2,
			inline: { decoded: 1 },
			asset: { decoded: 1 }
		});
	});
	it('queries each zone and follows the exact response until all 301 synthetic hikes have loaded', async () => {
		const { signal, run, zoneID, performQuery, fetchAllRecordZones, request } = setup();
		const other = { zoneName: 'other' };
		fetchAllRecordZones.mockResolvedValue({
			hasErrors: false,
			zones: [{ zoneID }, { zoneID: other }]
		});
		const pages = [0, 1, 2].map((n) =>
			page(
				Array.from({ length: 100 }, (_, i) => hike(n * 100 + i)),
				n === 2 ? null : 'secret' + String(n)
			)
		);
		for (const p of pages) performQuery.mockResolvedValueOnce(p);
		performQuery.mockResolvedValueOnce(page([hike(300, asset())]));
		request.mockResolvedValue(new Response(line));
		const result = await run();
		expect(result).toMatchObject({
			zones: 2,
			zonesRead: 2,
			hikes: 301,
			pages: 4,
			invalidFields: 0,
			inline: { decoded: 300 },
			asset: { decoded: 1 },
			zonesMs: 10,
			firstPageMs: 20,
			elapsedMs: 30
		});
		expect(performQuery.mock.calls).toEqual([
			[
				{ recordType: 'CD_Hike' },
				{
					zoneID,
					desiredKeys: ['CD_distanceMeters', 'CD_durationSeconds', 'CD_route', 'CD_route_ckAsset'],
					resultsLimit: 100
				}
			],
			[pages[0]],
			[pages[1]],
			[{ recordType: 'CD_Hike' }, expect.objectContaining({ zoneID: other })]
		]);
		expect(request).toHaveBeenCalledWith(new URL('https://assets.icloud.com/route?secret'), {
			signal,
			cache: 'no-store',
			credentials: 'omit',
			redirect: 'error',
			referrerPolicy: 'no-referrer'
		});
		expect(JSON.stringify(result)).not.toContain('secret');
	});
	it('stops at a denied zone lookup without assuming why access failed', async () => {
		const { run, fetchAllRecordZones, performQuery } = setup();
		fetchAllRecordZones.mockRejectedValue(Error('secret'));
		expect(await run()).toMatchObject({
			stage: 'zones failed — incomplete',
			reason: 'SDK or transport'
		});
		fetchAllRecordZones.mockResolvedValue({ hasErrors: false, zones: [] });
		expect((await run()).stage).toBe('empty zone list');
		expect(performQuery).not.toHaveBeenCalled();
	});
	it.each<[string, ...Awaited<ReturnType<Database['performQuery']>>[]]>([
		['cursor', page([], 'marker'), page([], 'marker')],
		['shape', page([hike(1), hike(1)])],
		['cursor', { ...page([]), moreComing: true }],
		['CloudKit response', { ...page([hike(1)]), hasErrors: true }],
		[
			'BAD_REQUEST',
			{ ...page([]), hasErrors: true, errors: [{ ckErrorCode: 'BAD_REQUEST', reason: 'secret' }] }
		]
	])('fails closed on a partial or inconsistent query %#', async (reason, ...pages) => {
		const { run, performQuery } = setup();
		for (const p of pages) performQuery.mockResolvedValueOnce(p);
		expect(await run()).toMatchObject({ stage: 'query failed — incomplete', reason });
	});
	it('distinguishes missing data, undecodable bytes and inaccessible assets', async () => {
		const { run, performQuery, request } = setup();
		const encoded = (s: string) => ({ CD_route: { value: btoa(s) } });
		performQuery.mockResolvedValue(
			page([
				hike(0, {}),
				hike(1, { ...asset(), ...encoded(line) }),
				hike(2, encoded('bplist00')),
				hike(3, encoded(line.replace('-1', '-100'))),
				hike(4, { CD_route: { value: '!' } }),
				hike(5, asset('https://icloud.com.invalid/secret')),
				hike(6, asset()),
				hike(7, asset()),
				hike(8, { ...encoded('[]'), CD_distanceMeters: { value: -1 } })
			])
		);
		request
			.mockResolvedValueOnce(new Response('secret', { status: 403 }))
			.mockRejectedValue(Error('secret'));
		const result = await run();
		expect(request).toHaveBeenCalledTimes(2);
		expect(result).toMatchObject({
			invalidFields: 1,
			missingOrAmbiguous: 2,
			inline: { found: 4, failed: 1, plist: 1, unknown: 2, decoded: 0 },
			asset: { found: 3, failed: 3, decoded: 0, networkOrCors: 1, http: 1, unsupportedOrigin: 1 }
		});
		expect(JSON.stringify(result)).not.toContain('secret');
	});

	it('allows the exact content host and refuses lookalikes, credentials and alternate ports', async () => {
		const { run, performQuery, request } = setup();
		const host = 'cvws.icloud-content.com';
		const origins = [
			'https://' + host,
			'http://' + host,
			'https://' + host + '.invalid',
			'https://foo.' + host,
			'https://other.icloud-content.com',
			'https://secret@' + host,
			'https://:x@' + host,
			'https://' + host + ':123'
		];
		performQuery.mockResolvedValue(
			page(origins.map((origin, i) => hike(i, asset(origin + '/B/test/${f}'))))
		);
		request.mockResolvedValue(new Response(line));
		expect((await run()).asset).toMatchObject({ decoded: 1, unsupportedOrigin: 7 });
		expect(request).toHaveBeenCalledTimes(1);
		expect(request.mock.calls[0]?.[0]).toEqual(
			new URL('https://cvws.icloud-content.com/B/test/route')
		);
	});
	it('caps the streamed body even with no declared size', async () => {
		const { run, performQuery, request } = setup();
		performQuery.mockResolvedValue(page([hike(1, asset())]));
		const cancel = vi.fn();
		request.mockResolvedValue(
			new Response(
				new ReadableStream({
					start(controller) {
						controller.enqueue(new Uint8Array(16 * 1024 * 1024 + 1));
					},
					cancel
				})
			)
		);
		expect((await run()).asset.tooLarge).toBe(1);
		expect(cancel).toHaveBeenCalledOnce();
	});
	it('discloses only allowlisted SDK codes', async () => {
		const { run, performQuery } = setup();
		performQuery
			.mockRejectedValueOnce({ ckErrorCode: 'ACCESS_DENIED' })
			.mockRejectedValue({ ckErrorCode: 'secret' });
		expect((await run()).reason).toBe('ACCESS_DENIED');
		expect((await run()).reason).toBe('SDK or transport');
	});
});
