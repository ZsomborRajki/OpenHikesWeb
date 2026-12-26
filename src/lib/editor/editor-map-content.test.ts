import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { aHike } from '#lib/hikes/hike.fixtures.ts';
import type { SharedPlace } from '#lib/hikes/share-document.ts';
import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
import type { MapContent } from '#lib/map/map-content.ts';
import type { EditPoint } from './edit-point.ts';
import {
	beginningStretch,
	editedRoute,
	movingCut,
	openedSession,
	type EditSession
} from './edit-session.ts';
import { lineOfHike } from './editable-line.ts';
import {
	editorMap,
	editorMapContent,
	type EditorMapActions,
	type EditorMapState,
	type EditorOnMap,
	openingFrame
} from './editor-map-content.ts';
import { LINE, PAUSED_LINE, point, some, STEP } from './route-edit.fixtures.ts';
import type { CutHandle } from './route-trim.ts';

const BENCH: SharedPlace = {
	name: 'Bench',
	kind: 'viewpoint',
	note: null,
	latitude: 0.0005,
	longitude: 0.005
};
const FRAME = { south: 0, west: 0, north: 0.001, east: 0.01 };

function stateOf(session: EditSession, overrides: Partial<EditorMapState> = {}): EditorMapState {
	return {
		session,
		edited: editedRoute(session),
		tint: '#1B7F3B',
		places: [BENCH],
		grip: null,
		canPull: true,
		frame: FRAME,
		...overrides
	};
}

/** What the map was asked to do, in order. */
function recorder(): EditorMapActions & { readonly asked: unknown[][] } {
	const asked: unknown[][] = [];
	return {
		asked,
		onTake: () => asked.push(['take']),
		onMoveHandle: (handle: CutHandle, toward: Coordinate) => asked.push(['move', handle, toward]),
		onStepHandle: (handle, by, isLong) => asked.push(['step', handle, by, isLong]),
		onTakeHold: (at) => asked.push(['hold', at]),
		onPull: (through) => asked.push(['pull', through])
	};
}

/** Each line by its id, as the longitudes of its pieces' points in thousandths of a degree. */
function drawn(content: MapContent): Record<string, number[][]> {
	return Object.fromEntries(
		content.lines.map((line) => [
			line.id,
			line.pieces.map((piece) => piece.map(({ longitude }) => Math.round(longitude * 1e6) / 1e3))
		])
	);
}

describe('the map behind an edit', () => {
	it('draws what the cuts keep in the hike’s color, what they cut off gray, and a handle on each cut', () => {
		const whole = some(openedSession(LINE));
		const session = movingCut(movingCut(whole, 'start', STEP * 2.5), 'end', STEP * 8);

		const content = editorMapContent(en, stateOf(session), recorder());

		expect(drawn(content)).toEqual({
			'removed-0': [[0, 1, 2, 2.5]],
			kept: [[2.5, 3, 4, 5, 6, 7, 8]],
			'removed-1': [[8, 9, 10]]
		});
		// Gray under the kept line.
		expect(content.lines.map(({ role, color, pressable }) => [role, color, pressable])).toEqual([
			['removed', null, false],
			['removed', null, false],
			['route', '#1B7F3B', true]
		]);
		expect(
			content.markers.map(({ id, role, label, draggable, coordinate }) => [
				id,
				role,
				label,
				draggable,
				Math.round(coordinate.longitude * 1e6) / 1e3
			])
		).toEqual([
			['place-0', 'place', 'Bench', false, 5],
			['start-handle', 'handle', 'Start handle on the map', true, 2.5],
			['end-handle', 'handle', 'End handle on the map', true, 8]
		]);
		expect(content.frame).toBe(FRAME);
	});

	it('draws nothing cut off a line left whole, and breaks the kept line where the hiker paused', () => {
		const session = some(openedSession(PAUSED_LINE));

		const content = editorMapContent(en, stateOf(session, { places: [] }), recorder());

		expect(drawn(content)).toEqual({
			kept: [
				[0, 1, 2, 3, 4],
				[5, 6, 7, 8, 9, 10]
			]
		});
	});

	it('draws the stretch picked out over the whole line, and lets no press take hold of it', () => {
		const cut = movingCut(some(openedSession(LINE)), 'start', STEP * 2);
		const session = some(beginningStretch(cut));

		const content = editorMapContent(en, stateOf(session, { canPull: false }), recorder());

		// The middle third of what the cuts left.
		expect(drawn(content).picked).toEqual([[4.667, 5, 6, 7, 7.333]]);
		expect(drawn(content).kept).toEqual([[2, 3, 4, 5, 6, 7, 8, 9, 10]]);
		expect(content.lines.at(-1)?.role).toBe('picked');
		expect(content.interaction.onLinePress).toBeNull();
		expect(content.interaction.onMapPress).toBeNull();
	});

	it('draws the stretch a pull redraws, and the spot it goes through, which a drag pulls', () => {
		const session = some(openedSession(LINE));
		const via = { latitude: 0.001, longitude: 0.005 };
		const actions = recorder();

		const content = editorMapContent(
			en,
			stateOf(session, {
				grip: { stretch: { from: STEP * 4, to: STEP * 6 }, via, ground: session }
			}),
			actions
		);
		content.interaction.onMarkerMove?.('via', via);

		expect(drawn(content).picked).toEqual([[4, 5, 6]]);
		expect(content.markers.find((marker) => marker.id === 'via')).toMatchObject({
			role: 'via',
			label: 'Spot the line is pulled through',
			draggable: true,
			coordinate: via
		});
		expect(actions.asked).toEqual([['pull', via]]);
	});

	it('takes hold of the line where it was pressed, and moves the handle taken and let go', () => {
		const actions = recorder();
		const content = editorMapContent(en, stateOf(some(openedSession(LINE))), actions);
		const at = { latitude: 0, longitude: 0.003 };

		content.interaction.onLinePress?.(
			{ lineId: 'kept', coordinate: at, pieceIndex: 0, segmentIndex: 3 },
			{ latitude: 0.00001, longitude: 0.003 }
		);
		content.interaction.onMarkerTake?.('start-handle');
		content.interaction.onMarkerMove?.('start-handle', at);
		content.interaction.onMarkerMove?.('end-handle', at);
		content.interaction.onMarkerTake?.('place-0');
		content.interaction.onMarkerMove?.('place-0', at);

		expect(actions.asked).toEqual([
			['hold', at],
			['take'],
			['move', 'start', at],
			['move', 'end', at]
		]);
	});

	it('steps a handle along the line by its keys, and nothing else', () => {
		const actions = recorder();
		const content = editorMapContent(en, stateOf(some(openedSession(LINE))), actions);

		content.interaction.onMarkerStep?.('end-handle', -1, false);
		content.interaction.onMarkerStep?.('start-handle', 1, true);
		content.interaction.onMarkerStep?.('via', 1, false);
		content.interaction.onMarkerTake?.('via');

		expect(actions.asked).toEqual([
			['step', 'end', -1, false],
			['step', 'start', 1, true],
			['take']
		]);
	});

	it('draws a line across the antimeridian the short way, with its handles and places on it', () => {
		const across: EditPoint[] = [179.998, 179.999, -180, -179.999].map((longitude, index) =>
			point(longitude * 1000, { at: index * 60 })
		);
		const session = some(openedSession(across));

		const content = editorMapContent(
			en,
			stateOf(session, { places: [{ ...BENCH, longitude: -179.9995 }] }),
			recorder()
		);

		expect(drawn(content).kept).toEqual([[179998, 179999, 180000, 180001]]);
		expect(content.markers.map(({ coordinate }) => coordinate.longitude)).toEqual([
			180.0005, 179.998, 180.001
		]);
	});

	it('maps whatever the editor has open, hands it every press, and holds pulls while it is busy', () => {
		const asked: unknown[][] = [];
		const line = { ...lineOfHike(aHike()), route: LINE, places: [] };
		const session = some(openedSession(LINE));
		const editor: EditorOnMap = {
			session,
			line,
			editedRoute: LINE,
			grip: null,
			canMakeSteps: true,
			beginDrag: () => asked.push(['take']),
			moveCutToward: (handle, toward) => asked.push(['move', handle, toward]),
			stepCut: (handle, by, isLong) => asked.push(['step', handle, by, isLong]),
			takeHold: (at) => asked.push(['hold', at]) > 0,
			pullTo: (through) => Promise.resolve(asked.push(['pull', through]) > 0)
		};
		const at = { latitude: 0, longitude: 0.002 };

		const content = editorMap(en, editor, FRAME);
		content.interaction.onLinePress?.(
			{ lineId: 'kept', coordinate: at, pieceIndex: 0, segmentIndex: 2 },
			at
		);
		content.interaction.onMarkerTake?.('end-handle');
		content.interaction.onMarkerMove?.('end-handle', at);
		content.interaction.onMarkerStep?.('end-handle', 1, false);
		content.interaction.onMarkerMove?.('via', at);

		expect(content.lines.find((each) => each.id === 'kept')?.color).toBe(line.tint);
		expect(content.frame).toBe(FRAME);
		expect(asked).toEqual([
			['hold', at],
			['take'],
			['move', 'end', at],
			['step', 'end', 1, false],
			['pull', at]
		]);
		expect(
			editorMap(en, { ...editor, canMakeSteps: false }, FRAME).interaction.onLinePress
		).toBeNull();
		expect(editorMap(en, { ...editor, session: null }, FRAME)).toBe(EMPTY_MAP_CONTENT);
		expect(editorMap(en, { ...editor, line: null }, FRAME)).toBe(EMPTY_MAP_CONTENT);
	});

	it('frames a line as it opens with its places, as the hike’s own screen does', () => {
		const line = { ...lineOfHike(aHike()), route: LINE, places: [{ ...BENCH, latitude: 0.002 }] };

		expect(openingFrame(line)).toEqual({ south: 0, west: 0, north: 0.002, east: 0.01 });
		expect(openingFrame(null)).toBeNull();
	});
});
