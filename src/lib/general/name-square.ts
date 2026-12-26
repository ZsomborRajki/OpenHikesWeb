export const MAX_SQUARE_NAMES = 4096;

// These are the FTS area tokens in the existing names index.
export function area(latitude: number, longitude: number, scale: 1 | 4 = 1) {
	return (
		(scale === 1 ? 'g' : 'q') +
		String(Math.floor(latitude * scale) + 90 * scale) +
		'x' +
		String((Math.floor(longitude * scale) + 540 * scale) % (360 * scale))
	);
}
export function validSquare(value: unknown): value is string {
	if (typeof value !== 'string') return false;
	const match = /^q(0|[1-9]\d{0,2})x(0|[1-9]\d{0,3})$/.exec(value);
	return !!match && Number(match[1]) < 720 && Number(match[2]) < 1440;
}
