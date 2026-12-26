export { words } from '#lib/general/name-words.ts';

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
