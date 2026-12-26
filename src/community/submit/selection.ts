interface Coordinate {
	latitude: number;
	longitude: number;
}
interface Point extends Coordinate {
	elevation?: number;
	startsSegment?: boolean;
}
interface Place extends Coordinate {
	name: string;
	symbol: string;
	note: string;
}
export interface Sample {
	id: string;
	title: string;
	day: string;
	data: { route: Point[]; places: Place[] } | null;
	listing: string | null;
	notes: string;
}
export interface Library {
	choices(): readonly Sample[];
}

// Keep library IDs, absolute times and unselected fields off the wire.
// CommunityRoutePayload needs a UUID to distinguish places within this
// document. Derive a local ordinal so a retry produces identical bytes.
export function routeFor(item: Sample, includeNotes: boolean) {
	if (!item.data) return null;
	return {
		route: item.data.route.map(({ latitude, longitude, elevation, startsSegment }) => ({
			latitude,
			longitude,
			elevation,
			...(startsSegment ? { boundary: 'paused' } : {})
		})),
		places: item.data.places.map(({ latitude, longitude, name, symbol, note }, index) => ({
			id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
			latitude,
			longitude,
			name,
			symbol,
			note: includeNotes ? note : ''
		}))
	};
}
