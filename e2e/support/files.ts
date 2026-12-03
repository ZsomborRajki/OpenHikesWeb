//
// GPX files, as a reader hands them to the page: chosen with its button, or
// dropped onto it. The one place the suites keep the files they hand over.
//

import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** A file as the page is handed one: its name, its type and its text. */
export interface GivenFile {
	readonly name: string;
	readonly mimeType: string;
	readonly text: string;
}

/** The golden walk as the GPX file it was shared from. */
export async function loopFile(): Promise<GivenFile> {
	return {
		name: 'thumsee-loop.gpx',
		mimeType: 'application/gpx+xml',
		text: await readFile(path.join(import.meta.dirname, '../fixtures/thumsee-loop.gpx'), 'utf8')
	};
}

/**
 * A recording left running in the car: a kilometer due north at 20 m/s,
 * then a kilometer walked on at a little over a meter a second, timed.
 */
export function driveThenWalk(): GivenFile {
	const start = Date.UTC(2026, 5, 12, 7);
	const points = Array.from({ length: 21 }, (_, index) => {
		const seconds = index <= 10 ? index * 5 : 50 + (index - 10) * 80;
		const time = new Date(start + seconds * 1000).toISOString();
		return `<trkpt lat="${(47.7 + index * 0.0009).toFixed(7)}" lon="12.86"><time>${time}</time></trkpt>`;
	});
	return {
		name: 'drive-then-walk.gpx',
		mimeType: 'application/gpx+xml',
		text: `<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`
	};
}

/** Chooses `file` with the page's button, as a reader picks one from their files. */
export async function chooseFile(
	page: Page,
	file: GivenFile,
	button = 'Choose a GPX File'
): Promise<void> {
	const choosing = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: button }).click();
	await (
		await choosing
	).setFiles({ name: file.name, mimeType: file.mimeType, buffer: Buffer.from(file.text) });
}

/** Drops `file` onto the map, as a reader drags one onto the page. */
export async function dropFile(page: Page, file: GivenFile): Promise<void> {
	const dataTransfer = await page.evaluateHandle(({ name, mimeType, text }) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File([text], name, { type: mimeType }));
		return transfer;
	}, file);
	const map = page.getByRole('region', { name: 'Map', exact: true });
	await map.dispatchEvent('dragover', { dataTransfer });
	await map.dispatchEvent('drop', { dataTransfer });
}
