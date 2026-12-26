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
	let tick = 0;
	const run = () =>
		readLibrary({
			database: { fetchAllRecordZones, performQuery },
			request,
			now: () => (tick += 10)
		});
	return { run, zoneID, request, performQuery, fetchAllRecordZones };
}
function asset(downloadURL = 'https://assets.icloud.com/${f}?secret') {
	return { CD_route_ckAsset: { value: { downloadURL } } };
}

describe('Development private library', () => {
	it('queries each zone and follows the exact response until all 301 synthetic hikes have loaded', async () => {
		const { run, zoneID, performQuery, fetchAllRecordZones, request } = setup();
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
		expect((await run()).stage).toBe('zones failed — incomplete');
		expect(performQuery).not.toHaveBeenCalled();
	});
	it.each([
		[page([], 'marker'), page([], 'marker')],
		[page([hike(1), hike(1)])],
		[{ ...page([]), moreComing: true }],
		[{ ...page([hike(1)]), hasErrors: true }]
	])('fails closed on a partial or inconsistent query %#', async (...pages) => {
		const { run, performQuery } = setup();
		for (const p of pages) performQuery.mockResolvedValueOnce(p);
		expect((await run()).stage).toBe('query failed — incomplete');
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
			asset: { found: 3, failed: 3, decoded: 0 }
		});
		expect(JSON.stringify(result)).not.toContain('secret');
	});
});
