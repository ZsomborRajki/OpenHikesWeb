import { readFileSync } from 'node:fs';
import type { Listing } from './publication.ts';

export const sample = JSON.parse(
	readFileSync('src/community/reader/fixtures/detail.json', 'utf8')
) as {
	listing: Listing;
	photos: { items: Record<string, unknown>[] };
};
