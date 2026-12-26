import type { RoutePoint } from '#lib/hikes/route.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
import type { CuratedTrail } from '#lib/trails/trail-cell-library.ts';
import type { outing } from './activity/outing.ts';

type Origin =
	| { readonly kind: 'file'; readonly name: string; readonly track: number }
	| { readonly kind: 'link'; readonly linkId: string }
	| { readonly kind: 'trail'; readonly relationId: number; readonly facts?: CuratedTrail['facts'] }
	| { readonly kind: 'maker' };

interface LibraryPoint extends RoutePoint {
	/** The editor inferred the leg arriving at this point. */
	readonly inferred?: boolean;
}

interface Line extends Pick<SharedHike, 'figures' | 'recorded' | 'kind'> {
	readonly route: readonly LibraryPoint[];
	/** Epoch milliseconds as in GpxLine. A link can have relative seconds but no clock. */
	readonly startsAt: number | null;
	readonly analysis: TrailAnalysis | null;
}

export interface LibraryHike extends Omit<SharedHike, keyof Line>, Line {
	readonly id: string;
	readonly source: Origin;
	readonly original?: Line;
}

export type Summary = Pick<
	LibraryHike,
	'id' | 'source' | 'title' | 'date' | 'kind' | 'tint' | 'figures'
> & {
	readonly revision: string;
	/** Random browser address, independent of the storage key or source. */
	readonly address: string;
	readonly outing: ReturnType<typeof outing>;
	readonly notes: string | null;
	readonly placeNames: readonly string[];
	readonly outline: readonly RoutePoint[];
};

export type Result<T> =
	| { readonly ok: true; readonly value: T }
	| {
			readonly ok: false;
			readonly problem:
				| 'withdrawal'
				| 'passphrase'
				| 'unreadable'
				| 'newer'
				| 'blocked'
				| 'unavailable'
				| 'full'
				| 'conflict'
				| 'missing'
				| 'invalid';
	  };

export type Version = Pick<Summary, 'id' | 'revision'>;
export interface Removed {
	readonly hike: LibraryHike;
	readonly address: string;
}
export type Problem = Extract<Result<never>, { ok: false }>['problem'];
export interface ProtectedLinks {
	bytes: Uint8Array;
	owners: readonly string[];
	passphrase: string;
}
export interface LinkSnapshot {
	bytes(count: number): number;
	seal(count: number, passphrase: string): Promise<Result<Uint8Array<ArrayBuffer> | null>>;
}
export interface HikeLibrary {
	linkSnapshot?(owners: readonly string[]): Promise<Result<LinkSnapshot>>;
	open(address: string): Promise<Result<{ hike: LibraryHike; revision: string }>>;
	removeMany(rows: readonly Version[]): Promise<Result<readonly Removed[]>>;
	restore(
		rows: readonly Removed[],
		keep?: readonly Version[],
		links?: ProtectedLinks
	): Promise<Result<void>>;
	list(): Promise<Result<readonly Summary[]>>;
	load(id: string): Promise<Result<{ hike: LibraryHike; revision: string }>>;
	/** Null creates. An edit or deletion needs the exact revision the hiker opened. */
	save(hike: LibraryHike, revision: string | null): Promise<Result<Summary>>;
	remove(id: string, revision: string): Promise<Result<void>>;
	/** Invalidation only. No hike data travels between tabs. */
	subscribe(changed: () => void): () => void;
}
