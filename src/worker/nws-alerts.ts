import { arrayAt, objectAt, type Fields } from '#lib/hikes/document-fields.ts';
import { validUntil, type Warning } from '#lib/hikes/weather.ts';

function text(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value !== 'string') throw new Error('Invalid warning');
	return value.replace(/[\p{Cf}\p{Cc}]/gu, (c) => (c === '\n' ? '\n' : ' ')).trim();
}

function notice(fields: Fields): Warning {
	const headline = text(fields.headline) || text(fields.event);
	const description = text(fields.description);
	const expires = Date.parse(text(fields.expires));
	const ends = text(fields.ends);
	if (ends && !Number.isFinite(Date.parse(ends))) throw new Error('Invalid hazard end');
	if (!headline || !description || !Number.isFinite(expires)) throw new Error('Incomplete warning');
	return {
		headline,
		description,
		expires,
		...(ends ? { ends: Date.parse(ends) } : {}),
		area: text(fields.areaDesc),
		issuer: text(fields.senderName),
		instruction: text(fields.instruction)
	};
}

// As in Android's NwsAlertsDecoder, a cancellation or update replaces
// every issue it references. A broken response cannot mean an all clear.
export function alerts(raw: unknown, now: number): Warning[] {
	const collection = objectAt(raw, 'alerts');
	const features = arrayAt(collection, 'features', 'alerts');
	if (collection.pagination || features.length > 100) throw new Error('Partial warnings');
	const superseded = new Set<string>();
	const active = new Map<string, Warning>();
	for (const feature of features) {
		const fields = objectAt(objectAt(feature, 'feature').properties, 'warning');
		const status = text(fields.status).toLowerCase();
		if (['test', 'exercise', 'draft', 'system'].includes(status)) continue;
		if (status && status !== 'actual') throw new Error('Unknown status');
		const id = text(fields.id);
		if (!id) throw new Error('Missing id');
		replaceEarlier(fields, superseded);
		if (text(fields.messageType).toLowerCase() === 'cancel') continue;
		const warning = notice(fields);
		active.set(id, warning);
	}
	for (const id of superseded) active.delete(id);
	const result = [...active.values()];
	if (result.some((w) => validUntil(w) <= now)) throw new Error('Stale warning');
	return result;
}

function replaceEarlier(fields: Fields, superseded: Set<string>) {
	if (fields.references !== null && fields.references !== undefined) {
		for (const link of arrayAt(fields, 'references', 'warning')) {
			const identifier = text(objectAt(link, 'reference').identifier);
			if (!identifier) throw new Error('Missing reference');
			superseded.add(identifier);
		}
	}
}
