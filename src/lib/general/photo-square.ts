import { isCoordinate, type Coordinate } from './geodesy.ts';

// Fixed twentieths of a degree. A circle of 4.5 km reaches every corner
// with room for photos just across an edge, including the date line.
const scale = 20;
const columns = 360 * scale;
const rows = 180 * scale;

export function photoSquare({ latitude, longitude }: Coordinate) {
	if (!isCoordinate(latitude, longitude)) throw new Error('Invalid point');
	const x = (Math.floor(longitude * scale) + columns / 2) % columns;
	const y = Math.min(rows - 1, Math.floor(latitude * scale) + rows / 2);
	return y * columns + x;
}

export function photoCenter(square: unknown): Coordinate | null {
	if (
		typeof square !== 'number' ||
		!Number.isInteger(square) ||
		square < 0 ||
		square >= rows * columns
	)
		return null;
	return {
		latitude: (Math.floor(square / columns) - rows / 2 + 0.5) / scale,
		longitude: ((square % columns) - columns / 2 + 0.5) / scale
	};
}
