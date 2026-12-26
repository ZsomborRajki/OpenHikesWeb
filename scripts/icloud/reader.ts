/**
 * OpenHikes at 655b33a, MirroredCloudKitSchema.swift, Hike.swift and
 * OPERATIONS.md. SwiftData owns the encoding. Test a JSON hypothesis and
 * distinguish a binary plist from other unknown formats without dumping bytes.
 */
interface Zone {
	zoneName: string;
}
interface Hike {
	recordType: string;
	recordName: string;
	fields: Record<string, { value: unknown }>;
}
interface Page {
	hasErrors: boolean;
	records: Hike[];
	moreComing: boolean;
	continuationMarker?: string | null;
}
export interface Database {
	fetchAllRecordZones(): Promise<{ hasErrors: boolean; zones: { zoneID: Zone }[] }>;
	performQuery(
		query: { recordType: 'CD_Hike' } | Page,
		options?: { zoneID: Zone; desiredKeys: string[]; resultsLimit: number }
	): Promise<Page>;
}
function unique(hike: Hike, seen: Set<string>) {
	if (hike.recordType !== 'CD_Hike' || !hike.recordName || seen.has(hike.recordName)) throw Error();
	seen.add(hike.recordName);
}
function coordinate(point: unknown) {
	return (
		typeof point === 'object' &&
		point !== null &&
		'latitude' in point &&
		typeof point.latitude === 'number' &&
		Math.abs(point.latitude) <= 90 &&
		'longitude' in point &&
		typeof point.longitude === 'number' &&
		Math.abs(point.longitude) <= 180
	);
}
function decode(bytes: Uint8Array) {
	if (new TextDecoder().decode(bytes.slice(0, 8)) === 'bplist00') return 'plist';
	try {
		const points: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
		if (Array.isArray(points) && points.length >= 2 && points.every(coordinate)) return 'decoded';
	} catch {
		/* Only a count leaves the reader. */
	}
	return 'unknown';
}
async function download(asset: unknown, request: typeof fetch) {
	if (
		typeof asset !== 'object' ||
		!asset ||
		!('downloadURL' in asset) ||
		typeof asset.downloadURL !== 'string'
	)
		throw Error();
	const url = new URL(asset.downloadURL.replace('${f}', 'route'));
	if (
		url.protocol !== 'https:' ||
		!url.hostname.endsWith('.icloud.com') ||
		url.username ||
		url.password ||
		url.port
	)
		throw Error();
	const response = await request(url, {
		cache: 'no-store',
		credentials: 'omit',
		redirect: 'error',
		referrerPolicy: 'no-referrer'
	});
	if (response.status !== 200) throw Error();
	return new Uint8Array(await response.arrayBuffer());
}
function counts() {
	return { found: 0, decoded: 0, plist: 0, unknown: 0, failed: 0 };
}
function report() {
	return {
		stage: 'zones',
		zones: 0,
		zonesRead: 0,
		pages: 0,
		hikes: 0,
		invalidFields: 0,
		missingOrAmbiguous: 0,
		inline: counts(),
		asset: counts(),
		zonesMs: 0,
		firstPageMs: null as number | null,
		elapsedMs: 0
	};
}
type Report = ReturnType<typeof report>;
function absent(value: unknown) {
	return value === null || value === undefined;
}
function validTotals(hike: Hike) {
	return ['CD_distanceMeters', 'CD_durationSeconds'].every((key) => {
		const value = hike.fields[key]?.value;
		if (key === 'CD_durationSeconds' && absent(value)) return true;
		return typeof value === 'number' && Number.isFinite(value) && value >= 0;
	});
}
async function inspect(hike: Hike, result: Report, request: typeof fetch) {
	if (!validTotals(hike)) result.invalidFields++;
	const inline = hike.fields.CD_route?.value;
	const asset = hike.fields.CD_route_ckAsset?.value;
	if (absent(inline) === absent(asset)) {
		result.missingOrAmbiguous++;
		return;
	}
	const source = absent(asset) ? result.inline : result.asset;
	source.found++;
	try {
		let bytes: Uint8Array;
		if (!absent(asset)) bytes = await download(asset, request);
		else if (typeof inline === 'string')
			bytes = Uint8Array.from(atob(inline), (c) => c.charCodeAt(0));
		else throw Error();
		source[decode(bytes)]++;
	} catch {
		source.failed++;
	}
}

interface Tools {
	database: Database;
	request: typeof fetch;
	now: () => number;
}
async function readZone(tools: Tools, zoneID: Zone, result: Report, start: number) {
	const seen = new Set<string>();
	const markers = new Set<string>();
	const desiredKeys = ['CD_distanceMeters', 'CD_durationSeconds', 'CD_route', 'CD_route_ckAsset'];
	let page = await tools.database.performQuery(
		{ recordType: 'CD_Hike' },
		{ zoneID, desiredKeys, resultsLimit: 100 }
	);
	for (;;) {
		if (page.hasErrors || typeof page.moreComing !== 'boolean') throw Error();
		result.firstPageMs ??= Math.round(tools.now() - start);
		result.pages++;
		for (const hike of page.records) {
			unique(hike, seen);
			result.hikes++;
			await inspect(hike, result, tools.request);
		}
		const marker = page.continuationMarker;
		if (!page.moreComing && absent(marker)) return;
		if (!page.moreComing || !marker || markers.has(marker)) throw Error();
		markers.add(marker);
		page = await tools.database.performQuery(page);
	}
}

export async function readLibrary(tools: Tools) {
	const result = report();
	const start = tools.now();
	try {
		const response = await tools.database.fetchAllRecordZones();
		if (response.hasErrors || !response.zones.length) throw Error();
		result.zones = response.zones.length;
		result.zonesMs = Math.round(tools.now() - start);
		result.stage = 'query';
		const seen = new Set<string>();
		for (const { zoneID } of response.zones) {
			if (!zoneID.zoneName || seen.has(zoneID.zoneName)) throw Error();
			seen.add(zoneID.zoneName);
			await readZone(tools, zoneID, result, start);
			result.zonesRead++;
		}
		result.stage = 'scan complete — compare counts';
	} catch {
		result.stage += ' failed — incomplete';
	}
	result.elapsedMs = Math.round(tools.now() - start);
	return result;
}
