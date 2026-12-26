import { vi, describe, expect, it } from 'vitest';
import { streamXmlParser } from '#lib/hikes/adapters/stream-xml-parser.ts';
import { readGpx, MAXIMUM_GPX_BYTES } from '#lib/hikes/gpx/gpx-reader.ts';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { value } from './library.fixtures.ts';
import { importFile } from './import-file.ts';

const route = [
	{ latitude: 41, longitude: 10 },
	{ latitude: 41.1, longitude: 10 }
] as const;
const place = { ...route[0], kind: 'place', name: 'Bench', note: 'Woods' };
const line = { name: null, startsAt: null, notes: null, route, places: [] };
const clock = new Date(2024, 5, 21, 14);
const timed = {
	...line,
	name: 'Woods',
	startsAt: clock.getTime(),
	places: [place],
	route: [
		{ ...route[0], seconds: 0 },
		{ ...route[1], seconds: 123 }
	]
};
function setup() {
	const library = new InMemoryHikeLibrary();
	const controller = new AbortController();
	const services = {
		library,
		parse: () => ({ ok: true as const, lines: [timed, line] }),
		digest: vi.fn((text: string) => Promise.resolve(text)),
		now: new Date(2025, 4, 12, 10),
		tint: '#abcdef'
	};
	return {
		library,
		controller,
		services,
		run: (file: File) => importFile(file, services, controller.signal)
	};
}
describe('GPX import', () => {
	it('dates each track independently and keeps the editor’s duplicate identity even if renamed', async () => {
		const { run, library } = setup();
		expect(await run(new File([], 'folder/Test.gpx'))).toEqual({ added: 2, refused: [] });
		expect((await run(new File([], 'renamed.GPX'))).refused.map((r) => r.problem)).toEqual([
			'conflict',
			'conflict'
		]);
		const rows = value(await library.list());
		expect(rows).toHaveLength(2);
		expect(rows).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					title: 'Woods',
					date: '2024-06-21',
					placeNames: ['Bench'],
					kind: 'walk',
					source: { kind: 'file', name: 'Test.gpx', track: 0 }
				}),
				expect.objectContaining({
					title: 'Test',
					date: '2025-05-12',
					kind: 'trail',
					source: { kind: 'file', name: 'Test.gpx', track: 1 }
				})
			])
		);
	});
	it('checks size before reading and reports unsupported and inaccessible files', async () => {
		const { run } = setup();
		const huge = new File([], 'large.gpx');
		Object.defineProperty(huge, 'size', { value: MAXIMUM_GPX_BYTES + 1 });
		const read = vi.spyOn(huge, 'text');
		expect((await run(huge)).refused[0]?.problem).toBe('tooLarge');
		expect(read).not.toHaveBeenCalled();
		const file = new File([], 'gone.gpx');
		vi.spyOn(file, 'text').mockRejectedValue(new Error('gone'));
		expect((await run(file)).refused[0]?.problem).toBe('file');
		expect((await run(new File([], 'a.txt'))).refused[0]?.problem).toBe('notGpx');
	});
	it('stops during hashing and continues after one hash fails', async () => {
		const { run, services, controller } = setup();
		services.digest.mockRejectedValueOnce(new Error('unavailable')).mockImplementationOnce(() => {
			controller.abort();
			return Promise.resolve('hash');
		});
		expect(await run(new File([], 'a.gpx'))).toEqual({
			added: 0,
			refused: [{ name: 'a.gpx · track 1', problem: 'unavailable' }]
		});
		expect(await run(new File([], 'a.gpx'))).toEqual({ added: 0, refused: [] });
	});
	it('reports mixed files and keeps the original track index even after an empty or malformed track', async () => {
		const { services, library, controller } = setup();
		const parse = (text: string) =>
			readGpx(text, streamXmlParser, { now: clock.getTime(), offsetMinutesAt: () => 0 });
		const one = '<trkpt lat="47" lon="11"/>';
		const good = '<trk><name>Valid</name>' + one + '<trkpt lat="47.01" lon="11"/></trk>';
		const file = new File(
			[
				'<gpx><trk><name>Short</name>' +
					one +
					'</trk>' +
					good +
					'<trk/><trk><trkpt lat="95" lon="11"/></trk></gpx>'
			],
			'mixed.gpx'
		);
		const result = await importFile(file, { ...services, parse }, controller.signal);
		expect(result).toEqual({
			added: 1,
			refused: [
				{ name: 'mixed.gpx · track 1', problem: 'tooShort' },
				{ name: 'mixed.gpx · track 3', problem: 'noTrack' },
				{ name: 'mixed.gpx · track 4', problem: 'noTrack' }
			]
		});
		expect(value(await library.list())[0]?.source).toMatchObject({ track: 1 });
	});
	it('limits source containers and reports skipped routes with the same keys as earlier editor saves', async () => {
		const { services, controller, library } = setup();
		const parse = (text: string) =>
			readGpx(text, streamXmlParser, { now: clock.getTime(), offsetMinutesAt: () => 0 });
		const run = (text: string) =>
			importFile(
				new File(['<gpx>' + text + '</gpx>'], 'test.gpx'),
				{ ...services, parse },
				controller.signal
			);
		const one = '<rtept lat="47" lon="11"/>';
		const valid = '<rte>' + one + '<rtept lat="47.01" lon="11"/></rte>';
		const mixed = '<rte>' + one + '</rte>' + valid;
		expect(await run('<trk/>'.repeat(50) + valid.replaceAll('rte', 'trk'))).toEqual({
			added: 0,
			refused: [{ name: 'test.gpx', problem: 'tooLarge' }]
		});
		expect(await run(mixed)).toEqual({
			added: 1,
			refused: [{ name: 'test.gpx · track 1', problem: 'tooShort' }]
		});
		expect(value(await library.list())[0]?.source).toMatchObject({ track: 1 });
		expect(await run(valid)).toMatchObject({ added: 0, refused: [{ problem: 'conflict' }] });
		const previous = setup();
		const legacy = async (text: string) =>
			importFile(
				new File(['<gpx>' + text + '</gpx>'], 'old.gpx'),
				{ ...previous.services, parse },
				controller.signal
			);
		expect((await legacy(valid.replaceAll('rte', 'trk'))).added).toBe(1);
		expect(await legacy(mixed.replaceAll('rte', 'trk'))).toMatchObject({
			added: 0,
			refused: [{ problem: 'tooShort' }, { problem: 'conflict' }]
		});
	});
});
