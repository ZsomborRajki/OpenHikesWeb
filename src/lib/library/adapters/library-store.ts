import type {
	HikeLibrary,
	LibraryHike,
	Result,
	Summary,
	Removed,
	Problem,
	ProtectedLinks,
	Version
} from '../hike-library.ts';
import { join, split, validSummary, validHike, type Records } from '../records.ts';

function problem(error: unknown): Problem {
	if (error instanceof Error) {
		if (error.name === 'QuotaExceededError') return 'full';
		if (error.name === 'ConstraintError') return 'conflict';
		if (error.name === 'VersionError') return 'newer';
		switch (error.message) {
			case 'withdrawal':
			case 'passphrase':
			case 'unreadable':
			case 'conflict':
			case 'missing':
			case 'blocked':
			case 'invalid':
				return error.message;
		}
	}
	return 'unavailable';
}
export async function outcome<T>(operation: () => Promise<T>): Promise<Result<T>> {
	try {
		return { ok: true, value: await operation() };
	} catch (error) {
		return { ok: false, problem: problem(error) };
	}
}

export interface Change {
	id: string;
	revision: string | null;
	/** null deletes. undefined checks a skipped row without changing it. */
	next: Records | null | undefined;
}

export function compare(current: Records | null, change: Change) {
	if ((current?.summary.revision ?? null) !== change.revision) throw new Error('conflict');
	if (current && change.next)
		change.next.summary = { ...change.next.summary, address: current.summary.address };
}

export abstract class LibraryStore implements HikeLibrary {
	protected readonly listeners = new Set<() => void>();
	protected abstract summaries(): Promise<Summary[]>;
	protected abstract read(id: string, byAddress: boolean): Promise<Records | null>;
	protected abstract write(changes: Change[], links?: ProtectedLinks): Promise<Records[]>;
	protected abstract revision(): string;

	subscribe(changed: () => void): () => void {
		this.listeners.add(changed);
		return () => {
			this.listeners.delete(changed);
		};
	}
	protected changed(): void {
		// A broken observer cannot undo a commit or suppress the next observer.
		for (const listener of [...this.listeners]) {
			try {
				listener();
			} catch {
				continue;
			}
		}
	}
	list() {
		return outcome(() => this.summaries());
	}
	open(address: string) {
		return this.#get(address, true);
	}
	load(id: string) {
		return this.#get(id, false);
	}
	#get(id: string, byAddress: boolean) {
		return outcome(async () => {
			const records = await this.read(id, byAddress);
			if (!records) throw new Error('missing');
			return { hike: join(records), revision: records.summary.revision };
		});
	}
	save(hike: LibraryHike, revision: string | null) {
		return outcome(async () => {
			if (!validHike(hike)) throw new Error('invalid');
			const next = split(structuredClone(hike), this.revision(), crypto.randomUUID());
			await this.write([{ id: hike.id, revision, next }]);
			this.changed();
			return next.summary;
		});
	}
	async remove(id: string, revision: string): Promise<Result<void>> {
		const result = await this.removeMany([{ id, revision }]);
		return result.ok ? { ok: true, value: undefined } : result;
	}
	removeMany(rows: readonly Version[]) {
		return outcome(async () => {
			const removed = await this.write(
				rows.map(({ id, revision }) => ({ id, revision, next: null }))
			);
			this.changed();
			return removed.map((pair) => ({ hike: join(pair), address: pair.summary.address }));
		});
	}
	restore(rows: readonly Removed[], keep: readonly Version[] = [], links?: ProtectedLinks) {
		return outcome(async () => {
			const changes = rows.map(({ hike, address }) => {
				if (!validHike(hike)) throw new Error('invalid');
				const next = split(structuredClone(hike), this.revision(), address);
				if (!validSummary(next.summary)) throw new Error('invalid');
				return { id: hike.id, revision: null, next };
			});
			await this.write(
				[...changes, ...keep.map(({ id, revision }) => ({ id, revision, next: undefined }))],
				links
			);
			if (rows.length || links) this.changed();
		});
	}
}
