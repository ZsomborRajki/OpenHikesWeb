import type { RoutePoint } from '#lib/hikes/route.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';

type Origin =
	| { readonly kind: 'file'; readonly name: string; readonly track: number }
	| { readonly kind: 'link'; readonly linkId: string }
	| { readonly kind: 'trail'; readonly relationId: number }
	| { readonly kind: 'maker' };

interface LibraryPoint extends RoutePoint {
	/** The editor inferred the leg arriving at this point. */
	readonly inferred?: boolean;
}

export interface LibraryHike extends SharedHike {
	readonly route: readonly LibraryPoint[];
	readonly id: string;
	readonly source: Origin;
	/** Epoch milliseconds as in GpxLine. A link can have relative seconds but no clock. */
	readonly startsAt: number | null;
	readonly analysis: TrailAnalysis | null;
}

export type Summary = Pick<
	LibraryHike,
	'id' | 'source' | 'title' | 'date' | 'kind' | 'tint' | 'figures'
> & {
	readonly revision: string;
	readonly outline: readonly RoutePoint[];
};

export type Result<T> =
	| { readonly ok: true; readonly value: T }
	| {
			readonly ok: false;
			readonly problem:
				| 'unreadable'
				| 'newer'
				| 'blocked'
				| 'unavailable'
				| 'full'
				| 'conflict'
				| 'missing'
				| 'invalid';
	  };

export interface HikeLibrary {
	list(): Promise<Result<readonly Summary[]>>;
	load(id: string): Promise<Result<{ hike: LibraryHike; revision: string }>>;
	/** Null creates. An edit or deletion needs the exact revision the hiker opened. */
	save(hike: LibraryHike, revision: string | null): Promise<Result<Summary>>;
	remove(id: string, revision: string): Promise<Result<void>>;
	/** Invalidation only. No hike data travels between tabs. */
	subscribe(changed: () => void): () => void;
}
