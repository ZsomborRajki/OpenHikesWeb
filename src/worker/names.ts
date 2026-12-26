// The exporter and the Worker must break names into exactly the same words.
// In particular, unicode61 alone neither folds ß to ss nor ignores accents
// in every script. Restrict MATCH terms to letters and numbers.
export function words(name: string): string[] {
	return (
		name
			.normalize('NFKD')
			.toLowerCase()
			.replace(/\p{M}/gu, '')
			.replaceAll('ß', 'ss')
			.replaceAll('ł', 'l')
			.replaceAll('ø', 'o')
			.replaceAll('đ', 'd')
			.replaceAll('ı', 'i')
			.replaceAll('æ', 'ae')
			.replaceAll('œ', 'oe')
			.replaceAll('ς', 'σ')
			.match(/[\p{L}\p{N}]+/gu) ?? []
	);
}

// A second indexed column lets a nearby village compete even if hundreds
// of cities around the world share its first two letters.
export function area(latitude: number, longitude: number, scale: 1 | 4 = 1): string {
	return (
		(scale === 1 ? 'g' : 'q') +
		String(Math.floor(latitude * scale) + 90 * scale) +
		'x' +
		String((Math.floor(longitude * scale) + 540 * scale) % (360 * scale))
	);
}
