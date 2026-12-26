import type { Summary } from './hike-library.ts';

export type Order = 'newest' | 'name' | 'longest' | 'hilliest';

// HikeListSort.swift gives ties to the newest. A day without a measurement
// follows even a measured zero, and vertical distance counts both directions.
export function ordered(rows: readonly Summary[], order: Order, locale?: string): Summary[] {
	const names = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
	const keys = rows.map((row) => {
		const { distanceMeters, ascentMeters, descentMeters } = row.figures;
		const vertical =
			ascentMeters === null || descentMeters === null ? null : ascentMeters + descentMeters;
		const name =
			order === 'name'
				? row.title.toLocaleLowerCase(locale).normalize('NFKD').replace(/\p{M}/gu, '')
				: '';
		const figure = order === 'longest' ? distanceMeters : order === 'hilliest' ? vertical : null;
		return { row, name, figure: figure ?? -1 };
	});
	keys.sort(
		(a, b) =>
			b.figure - a.figure ||
			(order === 'name' ? names.compare(a.name, b.name) : 0) ||
			(a.row.date < b.row.date ? 1 : a.row.date > b.row.date ? -1 : 0)
	);
	return keys.map(({ row }) => row);
}
