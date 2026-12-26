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
		const value = tags.get(key)?.trim();
		if (!value || !/^\+?[\d ().-]+$/u.test(value)) continue;
		const number = value.replace(/[ ().-]/gu, '');
		if (/^\+?\d{3,15}$/u.test(number)) return number;
	}
	return null;
}
