import { describe, it, expect } from 'vitest';
import { droppedFiles } from './dropped-files.ts';

function drop(items: unknown[], files: File[] = []) {
	return { items, files } as unknown as DataTransfer;
}
function folder(...pages: unknown[][]) {
	return {
		isDirectory: true,
		createReader: () => ({
			readEntries: (resolve: (files: unknown[]) => void) => resolve(pages.shift() ?? [])
		})
	};
}
function entry(file: File) {
	return { name: file.name, file: (resolve: (file: File) => void) => resolve(file) };
}
describe('Dropped GPX files', () => {
	it('takes an available file during the drop even if its entry cannot be reopened', async () => {
		const file = new File(['<gpx/>'], 'walk.gpx');
		const stale = {
			name: file.name,
			isDirectory: false,
			file: () => {
				throw new Error('expired');
			}
		};
		const data = drop([{ kind: 'file', webkitGetAsEntry: () => stale, getAsFile: () => file }]);
		expect(await droppedFiles(data, new AbortController().signal)).toEqual({
			files: [file],
			refused: []
		});
	});
	it('exhausts every directory page, enters nested folders, and reports inaccessible entries', async () => {
		const first = new File([], 'first');
		const second = new File([], 'second');
		const directory = folder(
			[entry(first)],
			[
				folder([entry(second)]),
				{
					name: 'locked',
					file: () => {
						throw new Error('denied');
					}
				}
			]
		);
		const items = [
			{ kind: 'string' },
			{ kind: 'file', webkitGetAsEntry: () => directory },
			{ kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => null }
		];
		expect(await droppedFiles(drop(items), new AbortController().signal)).toEqual({
			files: [first, second],
			refused: ['File', 'locked']
		});
	});
	it('can stop while a page arrives and handles both file-only fallback forms', async () => {
		const controller = new AbortController();
		const file = new File([], 'first');
		for (const data of [
			drop([], [file]),
			drop([{ kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => file }])
		]) {
			expect((await droppedFiles(data, controller.signal)).files).toEqual([file]);
		}
		const page = folder([entry(file)]);
		const reader = page.createReader;
		page.createReader = () => {
			controller.abort();
			return reader();
		};
		const data = drop([
			{ kind: 'file', webkitGetAsEntry: () => page },
			{ kind: 'file', webkitGetAsEntry: () => entry(file), getAsFile: () => null }
		]);
		expect((await droppedFiles(data, controller.signal)).files).toEqual([]);
	});
});
