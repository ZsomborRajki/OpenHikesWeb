import type { HikeLibrary, LibraryHike, Result, Summary } from '../hike-library.ts';
import { join, split, validHike, type Records } from '../records.ts';

function problem(error: unknown): Extract<Result<never>, { ok: false }>['problem'] {
	if (error instanceof Error) {
		if (error.name === 'QuotaExceededError') return 'full';
		if (error.name === 'VersionError') return 'newer';
		switch (error.message) {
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
async function outcome<T>(operation: () => Promise<T>): Promise<Result<T>> {
	try {
		return { ok: true, value: await operation() };
	} catch (error) {
		return { ok: false, problem: problem(error) };
	}
}

export abstract class LibraryStore implements HikeLibrary {
	protected readonly listeners = new Set<() => void>();
	protected abstract summaries(): Promise<Summary[]>;
	protected abstract read(id: string): Promise<Records | null>;
	protected abstract write(
		id: string,
		revision: string | null,
		next: Records | null
	): Promise<void>;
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
	load(id: string) {
		return outcome(async () => {
			const records = await this.read(id);
			if (!records) throw new Error('missing');
			return { hike: join(records), revision: records.summary.revision };
		});
	}
	save(hike: LibraryHike, revision: string | null) {
		return outcome(async () => {
			if (!validHike(hike)) throw new Error('invalid');
			const next = split(structuredClone(hike), this.revision());
			await this.write(hike.id, revision, next);
			this.changed();
			return next.summary;
		});
	}
	remove(id: string, revision: string) {
		return outcome(async () => {
			await this.write(id, revision, null);
			this.changed();
		});
	}
}
