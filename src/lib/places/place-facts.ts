import type { Catalog, Label } from '#lib/general/catalog.ts';

// Treat OSM links as untrusted text. Only offer ordinary web addresses
// without credentials and single phone numbers without dial commands.
export function website(tags: ReadonlyMap<string, string>): URL | null {
	for (const key of ['website', 'contact:website', 'url']) {
		const value = tags.get(key)?.trim();
		if (!value || !/^https?:\/\/[^/]/iu.test(value) || /[\s\\]/u.test(value)) continue;
		const url = URL.parse(value);
		if (url && !url.username && !url.password) return url;
	}
	return null;
}
export function phone(tags: ReadonlyMap<string, string>): string | null {
	for (const key of ['phone', 'contact:phone']) {
		for (const part of tags.get(key)?.split(';') ?? []) {
			const value = part.trim();
			if (!/^\+?[\d ().-]+$/u.test(value)) continue;
			// An optional domestic trunk prefix must not be dialed after the country code.
			const international = value.replace(/^(\+\d{1,3})[ .-]*\(0\)/u, '$1');
			if (international.startsWith('+') && international.includes('(0)')) continue;
			const number = international.replace(/[ ().-]/gu, '');
			if (/^\+?\d{3,15}$/u.test(number)) return number;
		}
	}
	return null;
}

// TrailPlaceCard.swift accepts an optional meter suffix. Leave other
// units and free text as the mapper wrote them.
export function placeElevation(value: string) {
	const number = value.trim().replace(/\s*m$/u, '');
	if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(number)) return null;
	const meters = Number(number);
	return Number.isFinite(meters) ? meters : null;
}

// Only translate whole values for their own key. A mapper can also put
// hours, prices, combinations and free text in these fields.
const common = {
	conditional: 'factConditional',
	limited: 'factLimited',
	unknown: 'factUnknown'
} as const;
const labels: Readonly<Record<string, Readonly<Record<string, Label>>>> = {
	fee: { ...common, yes: 'factYes', no: 'factNo' },
	drinking_water: { ...common, yes: 'waterMapped', no: 'factNo' },
	access: {
		...common,
		yes: 'accessPublic',
		public: 'accessPublic',
		no: 'accessDenied',
		private: 'accessPrivate',
		customers: 'accessCustomers',
		permissive: 'accessPermissive',
		permit: 'accessPermit',
		restricted: 'accessRestricted'
	}
};

export function placeFact(t: Catalog, key: string, value: string) {
	const values = Object.hasOwn(labels, key) ? labels[key] : undefined;
	const tag = value.trim().toLowerCase();
	const label = values && Object.hasOwn(values, tag) ? values[tag] : undefined;
	return label ? t[label] : value;
}
