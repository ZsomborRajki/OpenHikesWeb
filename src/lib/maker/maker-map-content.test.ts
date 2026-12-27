import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { LinePoint, ShadedStretch } from '#lib/map/map-surface.ts';
import {
	draftFrame,
	legAtPlace,
	makerMapContent,
	type MakerMapActions
} from './maker-map-content.ts';
import {
	applyingRoute,
	beginningRouting,
	draftOf,
	EMPTY_DRAFT,
	settingReturnsToStart,
	stopAt,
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
/** Where a press beside a line was: a few pixels off the point on it nearest the press, `AT`. */
const BESIDE: Coordinate = { latitude: 47.7503, longitude: 12.9 };

/** A press met the line `lineId`'s piece `pieceIndex` at `AT`. */
function onLine(lineId: string, pieceIndex: number): LinePoint {
	return { lineId, coordinate: AT, pieceIndex, segmentIndex: 0 };
}

/** Two stops 2 km apart on either side of the antimeridian, in Fiji, joined straight. */
function acrossTheAntimeridian(): TrailDraft {
	return draftOf(
		[
			stopAt('west', { latitude: -16.8, longitude: 179.99 }),
			stopAt('east', { latitude: -16.8, longitude: -179.99 })
		],
		{ ...EMPTY_DRAFT, followsPaths: false }
	);
}

/** How many degrees of longitude `coordinates` run across, west to east. */
function span(coordinates: readonly Coordinate[]): number {
	const longitudes = coordinates.map(({ longitude }) => longitude);
	return Math.max(...longitudes) - Math.min(...longitudes);
}

describe('maker map content', () => {
	it('tests a place against the actual leg under the pin, including a dashed leg', () => {
		const draft = drawing();
		const { lines } = makerMapContent(en, draft, [], null, recording().actions);
		const camera = {
			metersPerPixel: 10,
			project: ({ latitude, longitude }: Coordinate) => ({
				x: longitude * 10000,
				y: latitude * 10000
			})
		};
		expect(legAtPlace(draft, lines, spot(1.5, 0.0009), camera)).toBe(1);
		expect(legAtPlace(draft, lines, spot(2.5), camera)).toBe(2);
		expect(legAtPlace(draft, lines, spot(2.5, 0.0011), camera)).toBeUndefined();
		expect(legAtPlace(draft, lines, spot(1.5), undefined)).toBeUndefined();
	});
	it('draws the legs solid, in long dashes without a path, in short ones while they wait', () => {
		const { lines } = makerMapContent(en, drawing(), [], null, recording().actions);

		expect(lines.map((line) => [line.id, line.role, line.pattern, line.pieces.length])).toEqual([
			['alternative-0-0', 'alternative', 'solid', 1],
			['route', 'route', 'solid', 1],
			['routing', 'route', 'shortDashes', 1],
			['degraded', 'route', 'longDashes', 1]
		]);
		expect(lines.every((line) => line.pressable && line.color === null)).toBe(true);
	});

	it('draws the stretches it is colored in over the solid legs alone', () => {
		const { lines } = makerMapContent(en, drawing(), [STRETCH], null, recording().actions);

		expect(lines.map((line) => line.stretches)).toEqual([[], [STRETCH], [], []]);
	});

	it('puts a numbered pin on each stop that can be dragged, named by its number and role', () => {
		const loop = settingReturnsToStart(drawing(), true);

		const { markers } = makerMapContent(en, loop, [], null, recording().actions);

		expect(markers.map((marker) => [marker.id, marker.label, marker.glyph])).toEqual([
			['a', 'Stop 1, Start', '1'],
			['b', 'Stop 2', '2'],
			['c', 'Stop 3', '3'],
			['d', 'Stop 4', '4']
		]);
		expect(markers.every((marker) => marker.role === 'stop' && marker.draggable)).toBe(true);
		expect(
			makerMapContent(en, drawing(), [], null, recording().actions).markers.at(-1)?.label
		).toBe('Stop 4, Destination');
	});

	it('frames what it is handed, and nothing else', () => {
		const frame = { south: 47, west: 12, north: 48, east: 13 };

		expect(makerMapContent(en, drawing(), [], frame, recording().actions).frame).toBe(frame);
		expect(makerMapContent(en, EMPTY_DRAFT, [], null, recording().actions)).toMatchObject({
			lines: [],
			markers: [],
			frame: null
		});
	});

	it('puts a stop down where bare map is pressed, and into the leg whose line is', () => {
		const { actions, asked } = recording();
		const { interaction } = makerMapContent(en, drawing(), [], null, actions);

		interaction.onMapPress?.(AT);
		interaction.onLinePress?.(onLine('degraded', 0), BESIDE);
		interaction.onLinePress?.(onLine('routing', 0), BESIDE);
		interaction.onLinePress?.({ ...onLine('route', 0), segmentIndex: 1 }, BESIDE);
		interaction.onLinePress?.(onLine('gone', 0), BESIDE);

		expect(asked).toEqual([
			['add', AT, undefined],
			['add', BESIDE, 1],
			['add', BESIDE, 2],
			['add', BESIDE, 0],
			['add', BESIDE, undefined]
		]);
	});

	it('frames and draws a trail across the antimeridian the short way, as the viewer does', () => {
		const draft = acrossTheAntimeridian();
		const stretch = { shade: 'easy' as const, coordinates: draft.legs[0]?.coordinates ?? [] };

		const { lines, markers } = makerMapContent(en, draft, [stretch], null, recording().actions);
		const frame = draftFrame(draft);

		expect((frame?.east ?? 0) - (frame?.west ?? 0)).toBeCloseTo(0.02, 9);
		expect(lines.flatMap((line) => line.pieces.flat())).toHaveLength(2);
		expect(
			span([
				...lines.flatMap((line) => line.pieces.flat()),
				...lines.flatMap((line) => line.stretches.flatMap(({ coordinates }) => coordinates)),
				...markers.map(({ coordinate }) => coordinate)
			])
		).toBeCloseTo(0.02, 9);
	});

	it('puts down and moves a stop pressed past the antimeridian on the globe’s longitudes', () => {
		const { actions, asked } = recording();
		const { interaction } = makerMapContent(en, acrossTheAntimeridian(), [], null, actions);

		interaction.onMapPress?.({ latitude: -16.8, longitude: 180.005 });
		interaction.onMarkerMove?.('east', { latitude: -16.8, longitude: 180.02 });

		const longitudes = asked.map(
			(call) => (call.find((value) => typeof value === 'object') as Coordinate).longitude
		);
		expect(longitudes[0]).toBeCloseTo(-179.995, 9);
		expect(longitudes[1]).toBeCloseTo(-179.98, 9);
	});

	it('frames nothing for a drawing with no stops', () => {
		expect(draftFrame(EMPTY_DRAFT)).toBeNull();
	});

	it('takes the gray way pressed, and moves the stop let go', () => {
		const { actions, asked } = recording();
		const { interaction } = makerMapContent(en, drawing(), [], null, actions);

		interaction.onLinePress?.(onLine('alternative-0-0', 0), BESIDE);
		interaction.onMarkerMove?.('c', AT);
		interaction.onMarkerMove?.('gone', AT);

		expect(asked).toEqual([
			['choose', 0, 0],
			['move', 2, AT]
		]);
	});
});
