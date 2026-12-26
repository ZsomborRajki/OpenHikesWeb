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
interface ResponseStatus {
	hasErrors: unknown;
	errors?: unknown[];
}
interface Page extends ResponseStatus {
	records: Hike[];
	moreComing: boolean;
	continuationMarker?: string | null;
}
export interface Database {
	fetchAllRecordZones(): Promise<ResponseStatus & { zones: { zoneID?: Zone }[] }>;
	performQuery(
		query: { recordType: 'CD_Hike' } | Page,
		options?: { zoneID: Zone; desiredKeys: string[]; resultsLimit: number }
	): Promise<Page>;
}
function unique(hike: Hike, seen: Set<string>) {
	if (
		typeof hike.fields !== 'object' ||
		absent(hike.fields) ||
		hike.recordType !== 'CD_Hike' ||
		!hike.recordName ||
		seen.has(hike.recordName)
	)
		throw new Failure('shape');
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
// Keep a single synthetic route bounded even when Content-Length is missing.
const maxBytes = 16 * 1024 * 1024;
function locationFor(asset: unknown) {
	if (
		typeof asset !== 'object' ||
		!asset ||
		!('downloadURL' in asset) ||
		typeof asset.downloadURL !== 'string'
	)
		return;
	const url = URL.parse(asset.downloadURL.replace('${f}', 'route'));
	if (url?.protocol !== 'https:' || url.port !== '') return;
	if (url.username !== '' || url.password !== '') return;
	if (url.hostname === 'cvws.icloud-content.com' || url.hostname.endsWith('.icloud.com'))
		return url;
}
async function download(asset: unknown, { request, signal }: Tools) {
	const url = locationFor(asset);
	if (!url) return 'unsupportedOrigin';
	signal.throwIfAborted();
	const response = await request(url, {
		signal,
		cache: 'no-store',
		credentials: 'omit',
		redirect: 'error',
		referrerPolicy: 'no-referrer'
	});
	signal.throwIfAborted();
	if (response.status !== 200) {
		await response.body?.cancel();
		return 'http';
	}
	if (!response.body) return 'networkOrCors';
	const reader = response.body.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		signal.throwIfAborted();
		if (done) break;
		size += value.byteLength;
		if (size > maxBytes) {
			await reader.cancel();
			return 'tooLarge';
		}
		chunks.push(value);
	}
	return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
function inlineBytes(value: unknown) {
	if (typeof value !== 'string') throw Error();
	if (value.length > 4 * Math.ceil(maxBytes / 3)) return 'tooLarge';
	const raw = atob(value);
	if (raw.length > maxBytes) return 'tooLarge';
	return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function counts() {
	return { found: 0, decoded: 0, plist: 0, unknown: 0, failed: 0, tooLarge: 0 };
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
		asset: { ...counts(), unsupportedOrigin: 0, http: 0, networkOrCors: 0 },
		reason: '',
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
async function inspect(hike: Hike, result: Report, tools: Tools) {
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
		const bytes = absent(asset) ? inlineBytes(inline) : await download(asset, tools);
		tools.signal.throwIfAborted();
		if (typeof bytes !== 'string') source[decode(bytes)]++;
		else {
			source.failed++;
			if (bytes === 'tooLarge') source.tooLarge++;
			else result.asset[bytes]++;
		}
	} catch {
		tools.signal.throwIfAborted();
		source.failed++;
		if (!absent(asset)) result.asset.networkOrCors++;
	}
}
function cloudReason(error: unknown) {
	if (typeof error === 'object' && error && 'ckErrorCode' in error) {
		switch (error.ckErrorCode) {
			case 'ACCESS_DENIED':
			case 'AUTHENTICATION_REQUIRED':
			case 'AUTHENTICATION_FAILED':
			case 'BAD_REQUEST':
			case 'THROTTLED':
			case 'NETWORK_ERROR':
				return error.ckErrorCode;
		}
	}
	return 'SDK or transport';
}
class Failure extends Error {
	constructor(
		readonly reason: 'shape' | 'cursor' | 'CloudKit response' | ReturnType<typeof cloudReason>
	) {
		super();
	}
}
function checkResponse(response: ResponseStatus) {
	if (response.hasErrors === true) {
		if (response.errors?.length) throw new Failure(cloudReason(response.errors[0]));
		throw new Failure('CloudKit response');
	}
	if (response.hasErrors !== false) throw new Failure('shape');
}
function finished(page: Page, markers: Set<string>) {
	const marker = page.continuationMarker;
	if (!page.moreComing && absent(marker)) return true;
	if (!page.moreComing || typeof marker !== 'string' || !marker || markers.has(marker))
		throw new Failure('cursor');
	markers.add(marker);
	return false;
}
interface Tools {
	signal: AbortSignal;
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
		tools.signal.throwIfAborted();
		checkResponse(page);
		if (!Array.isArray(page.records) || typeof page.moreComing !== 'boolean')
			throw new Failure('shape');
		result.firstPageMs ??= Math.round(tools.now() - start);
		result.pages++;
		for (const hike of page.records) {
			unique(hike, seen);
			result.hikes++;
			await inspect(hike, result, tools);
			tools.signal.throwIfAborted();
		}
		if (finished(page, markers)) return;
		page = await tools.database.performQuery(page);
	}
}

export async function readLibrary(tools: Tools) {
	const result = report();
	const start = tools.now();
	try {
		tools.signal.throwIfAborted();
		const response = await tools.database.fetchAllRecordZones();
		tools.signal.throwIfAborted();
		checkResponse(response);
		if (!Array.isArray(response.zones)) throw new Failure('shape');
		result.zones = response.zones.length;
		result.zonesMs = Math.round(tools.now() - start);

		const seen = new Set<string>();
		for (const { zoneID } of response.zones) {
			result.stage = 'zones';
			if (!zoneID?.zoneName || seen.has(zoneID.zoneName)) throw new Failure('shape');
			seen.add(zoneID.zoneName);
			result.stage = 'query';
			await readZone(tools, zoneID, result, start);
			tools.signal.throwIfAborted();
			result.zonesRead++;
		}
		result.stage = result.zones === 0 ? 'empty zone list' : 'scan complete — compare counts';
	} catch (error) {
		result.reason = tools.signal.aborted
			? 'cancelled'
			: error instanceof Failure
				? error.reason
				: cloudReason(error);
		result.stage += ' failed — incomplete';
	}
	result.elapsedMs = Math.round(tools.now() - start);
	return result;
}
