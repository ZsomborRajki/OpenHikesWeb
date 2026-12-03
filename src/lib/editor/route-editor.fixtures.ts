//
// The doubles the route editor's suite builds it from: a router and a reader
// of the trail graph that each answer when the suite says so, and the tree a
// GPX parser would build, written by hand.
//

import type { Coordinate } from '#lib/general/geodesy.ts';
import type { XmlElement } from '#lib/hikes/gpx/gpx-document.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import type { TrailGraphLoad } from '#lib/routing/trail-graph-loader.ts';
import {
	straightRoute,
	type LegRoute,
	type SettledSnap,
	type TrailLegEnds
} from '#lib/routing/trail-leg-router.ts';
import type { LegAsking } from './reroute.ts';

/** A router that answers when the suite says so, oldest question first. */
export class ScriptedRouter implements LegAsking {
	readonly asked: { readonly ends: TrailLegEnds; readonly signal: AbortSignal | undefined }[] = [];
	readonly #waiting: PromiseWithResolvers<LegRoute | null>[] = [];
	/** How many times the editor had the router ask again for the squares that failed. */
	failuresForgotten = 0;

	route(ends: TrailLegEnds, signal?: AbortSignal): Promise<LegRoute | null> {
		const answer = Promise.withResolvers<LegRoute | null>();
		this.asked.push({ ends, signal });
		this.#waiting.push(answer);
		return answer.promise;
	}

	forgetFailures(): void {
		this.failuresForgotten += 1;
	}

	/**
	 * Answers the oldest question out: a way bent east between its ends, or
	 * the straight line in `snap`. Resolves once the editor has the answer.
	 */
	async answer(snap: SettledSnap = { status: 'snapped' }, points = 1): Promise<void> {
		const answer = this.#waiting.shift();
		const asked = this.asked[this.asked.length - this.#waiting.length - 1];
		if (answer === undefined || asked === undefined) throw new Error('Nobody asked the router.');
		answer.resolve(
			snap.status === 'snapped' ? bentWay(asked.ends, points) : straightRoute(asked.ends, snap)
		);
		await answer.promise;
		// The editor goes on in the same turn, or asks its next leg.
		await Promise.resolve();
	}
}

/** A way from a leg's start to its end through `points` points bent a little east. */
function bentWay({ start, end }: TrailLegEnds, points: number): LegRoute {
	const between = Array.from({ length: points }, (_, index) => {
		const fraction = (index + 1) / (points + 1);
		return {
			latitude: start.latitude + (end.latitude - start.latitude) * fraction,
			longitude: start.longitude + (end.longitude - start.longitude) * fraction + 0.001
		};
	});
	const coordinates = [start, ...between, end];
	return { coordinates, distanceMeters: 0, snap: { status: 'snapped' }, alternatives: [] };
}

/** The trail graph, read when the suite says so. */
export class ScriptedGraph {
	readonly asked: { readonly coordinates: readonly Coordinate[]; readonly signal: AbortSignal }[] =
		[];
	readonly #waiting: PromiseWithResolvers<TrailGraphLoad>[] = [];

	readonly read = (
		coordinates: readonly Coordinate[],
		signal: AbortSignal
	): Promise<TrailGraphLoad> => {
		const answer = Promise.withResolvers<TrailGraphLoad>();
		this.asked.push({ coordinates, signal });
		this.#waiting.push(answer);
		return answer.promise;
	};

	/** Answers read `index`, the last by default, with `graph` or none, once the editor has it. */
	async answer(graph: TrailGraph | null, index = this.#waiting.length - 1): Promise<void> {
		const answer = this.#waiting[index];
		if (answer === undefined) throw new Error('Nobody read the graph.');
		answer.resolve(
			graph === null ? { status: 'unavailable' } : { status: 'loaded', graph, complete: true }
		);
		await answer.promise;
		await Promise.resolve();
	}
}

/** A point of a GPX track, at the time it gives, written as a file writes one. */
type TreePoint = Coordinate & { readonly time?: string };

/** A GPX document's tree, as a parser would build it: a track for each list of points. */
export function gpxTree(...tracks: readonly (readonly TreePoint[])[]): XmlElement {
	const namespace = 'http://www.topografix.com/GPX/1/1';
	const element = (
		localName: string,
		children: XmlElement[] = [],
		attributes: Record<string, string> = {},
		text = ''
	): XmlElement => ({
		localName,
		namespaceURI: namespace,
		children,
		textContent: text,
		getAttribute: (name) => attributes[name] ?? null
	});
	return element(
		'gpx',
		tracks.map((points, index) =>
			element('trk', [
				element('name', [], {}, `Day ${String(index + 1)}`),
				element(
					'trkseg',
					points.map(({ latitude, longitude, time }) =>
						element('trkpt', time === undefined ? [] : [element('time', [], {}, time)], {
							lat: String(latitude),
							lon: String(longitude)
						})
					)
				)
			])
		)
	);
}
