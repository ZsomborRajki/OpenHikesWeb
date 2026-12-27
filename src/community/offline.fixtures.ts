import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import sharp from 'sharp';
import { check } from './mirror/checks.ts';
import type { Catalog } from './mirror/catalog.ts';
import type { Images } from './mirror/files.ts';
export function databaseFor(database: 'published' | 'waiting') {
	const db = new DatabaseSync(':memory:');

	const folder = new URL(`./${database}/`, import.meta.url);
	for (const migration of readdirSync(folder).sort()) {
		db.exec(readFileSync(new URL(migration, folder), 'utf8'));
	}
	return db;
}

export function adapter(db: DatabaseSync): Catalog {
	return {
		prepare(sql) {
			let values: SQLInputValue[] = [];
			return {
				bind(...args) {
					values = args;
					return this;
				},
				all() {
					return Promise.resolve({ results: db.prepare(sql).all(...values) });
				}
			};
		}
	};
}

export const images: Images = {
	async jpeg(input, width) {
		const image = sharp(input, { limitInputPixels: 1600 * 1600, failOn: 'warning' });
		const meta = await image.metadata();
		check(meta.width <= 1600 && meta.height <= 1600 && meta.format === 'jpeg');
		return image
			.rotate()
			.resize(width, width, { fit: 'inside', withoutEnlargement: true })
			.jpeg()
			.toBuffer();
	}
};

export function jpeg(width = 1600) {
	return sharp({ create: { width, height: 32, channels: 3, background: 'orange' } })
		.withExif({
			IFD0: { Copyright: 'discard', Model: 'sample camera' },
			IFD3: { GPSLatitude: '46/1 0/1 0/1', GPSLatitudeRef: 'N' }
		})
		.jpeg()
		.toBuffer();
}
