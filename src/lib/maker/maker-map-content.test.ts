import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { ShadedStretch } from '#lib/map/map-surface.ts';
import { makerMapContent, type MakerMapActions } from './maker-map-content.ts';
import {
	applyingRoute,
	beginningRouting,
	draftOf,
	EMPTY_DRAFT,
	settingReturnsToStart,
	type TrailDraft
} from './trail-draft.ts';
import { answerFor, spot, stopNamed } from './trail-maker.fixtures.ts';

/** Four stops: a leg snapped with a way beside it, a leg with no path, and a leg waiting. */
function drawing(): TrailDraft {
	let draft = draftOf(
		[stopNamed('a', 0), stopNamed('b', 1), stopNamed('c', 2), stopNamed('d', 3)],
		EMPTY_DRAFT
	);
	draft = beginningRouting(
		draft,
		draft.legs.map((leg) => leg.key)
	);
	const [first, second] = draft.legs;
	if (first === undefined || second === undefined) throw new Error('Four stops have three legs.');
	draft = applyingRoute(draft, first.ends, answerFor(first.ends, undefined, 1));
	return applyingRoute(
		draft,
		second.ends,
		answerFor(second.ends, { status: 'unmapped', gap: 'noPathBetween' })
	);
}

/** Actions that write down what was asked of them. */
function recording(): { actions: MakerMapActions; asked: unknown[][] } {
	const asked: unknown[][] = [];
	return {
		asked,
		actions: {
			onAddStop: (at, onLeg) => asked.push(['add', at, onLeg]),
			onMoveStop: (index, to) => asked.push(['move', index, to]),
			onChooseAlternative: (leg, alternative) => asked.push(['choose', leg, alternative])
		}
	};
}

const STRETCH: ShadedStretch = { shade: 'easy', coordinates: [spot(0), spot(0.5)] };
const AT: Coordinate = { latitude: 47.75, longitude: 12.9 };

describe('maker map content', () => {
	it('draws the legs solid, in long dashes without a path, in short ones while they wait', () => {
		const { lines } = makerMapContent(drawing(), [], null, recording().actions);

		expect(lines.map((line) => [line.id, line.role, line.pattern, line.pieces.length])).toEqual([
			['alternative-0-0', 'alternative', 'solid', 1],
			['route', 'route', 'solid', 1],
			['routing', 'route', 'shortDashes', 1],
			['degraded', 'route', 'longDashes', 1]
		]);
		expect(lines.every((line) => line.pressable && line.color === null)).toBe(true);
	});

	it('draws the stretches it is colored in over the solid legs alone', () => {
		const { lines } = makerMapContent(drawing(), [STRETCH], null, recording().actions);

		expect(lines.map((line) => line.stretches)).toEqual([[], [STRETCH], [], []]);
	});

	it('puts a numbered pin on each stop that can be dragged, named by its number and role', () => {
		const loop = settingReturnsToStart(drawing(), true);

		const { markers } = makerMapContent(loop, [], null, recording().actions);

		expect(markers.map((marker) => [marker.id, marker.label, marker.glyph])).toEqual([
			['a', 'Stop 1, Start', '1'],
			['b', 'Stop 2', '2'],
			['c', 'Stop 3', '3'],
			['d', 'Stop 4', '4']
		]);
		expect(markers.every((marker) => marker.role === 'stop' && marker.draggable)).toBe(true);
		expect(makerMapContent(drawing(), [], null, recording().actions).markers.at(-1)?.label).toBe(
			'Stop 4, Destination'
		);
	});

	it('frames what it is handed, and nothing else', () => {
		const frame = { south: 47, west: 12, north: 48, east: 13 };

		expect(makerMapContent(drawing(), [], frame, recording().actions).frame).toBe(frame);
		expect(makerMapContent(EMPTY_DRAFT, [], null, recording().actions)).toMatchObject({
			lines: [],
			markers: [],
			frame: null
		});
	});

	it('puts a stop down where bare map is pressed, and into the leg whose line is', () => {
		const { actions, asked } = recording();
		const { interaction } = makerMapContent(drawing(), [], null, actions);

		interaction.onMapPress?.(AT);
		interaction.onLinePress?.({
			lineId: 'degraded',
			coordinate: AT,
			pieceIndex: 0,
			segmentIndex: 0
		});
		interaction.onLinePress?.({
			lineId: 'routing',
			coordinate: AT,
			pieceIndex: 0,
			segmentIndex: 0
		});
		interaction.onLinePress?.({ lineId: 'route', coordinate: AT, pieceIndex: 0, segmentIndex: 1 });
		interaction.onLinePress?.({ lineId: 'gone', coordinate: AT, pieceIndex: 0, segmentIndex: 0 });

		expect(asked).toEqual([
			['add', AT, undefined],
			['add', AT, 1],
			['add', AT, 2],
			['add', AT, 0],
			['add', AT, undefined]
		]);
	});

	it('takes the gray way pressed, and moves the stop let go', () => {
		const { actions, asked } = recording();
		const { interaction } = makerMapContent(drawing(), [], null, actions);

		interaction.onLinePress?.({
			lineId: 'alternative-0-0',
			coordinate: AT,
			pieceIndex: 0,
			segmentIndex: 0
		});
		interaction.onMarkerMove?.('c', AT);
		interaction.onMarkerMove?.('gone', AT);

		expect(asked).toEqual([
			['choose', 0, 0],
			['move', 2, AT]
		]);
	});
});
