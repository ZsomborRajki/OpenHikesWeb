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
export function area(latitude: number, longitude: number): string {
	return (
		'g' +
		String(Math.floor(latitude) + 90) +
		'x' +
		String((((Math.floor(longitude) + 180) % 360) + 360) % 360)
	);
}
