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

export function matchesWords(parts: readonly string[], fields: readonly string[]) {
	const terms = words(fields.join(' '));
	return parts.length > 0 && parts.every((prefix) => terms.some((term) => term.startsWith(prefix)));
}
