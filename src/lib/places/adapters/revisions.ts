import type { Candidate, Summary } from '../photos/media.ts';

// The signature and expiry can differ between a place and an area.
// The Worker binds both sizes and the credit to a single fingerprint.
function revision(path: string) {
	return path.split('.')[2] ?? path;
}

export class Revisions {
	readonly #changed = new Set<string>();
	readonly #listeners = new Map<string, Set<() => void>>();
	changed(path: string) {
		return this.#changed.has(revision(path));
	}
	watch(path: string, remove: () => void) {
		const key = revision(path);
		const listeners = this.#listeners.get(key) ?? new Set<() => void>();
		this.#listeners.set(key, listeners);
		listeners.add(remove);
		if (this.#changed.has(key)) remove();
		return () => {
			listeners.delete(remove);
			if (!listeners.size) this.#listeners.delete(key);
		};
	}
	reject(path: string) {
		const key = revision(path);
		this.#changed.add(key);
		if (this.#changed.size > 256) this.#changed.delete(this.#changed.values().next().value ?? '');
		this.#listeners.get(key)?.forEach((remove) => remove());
	}
	filter(answer: Candidate[] | Summary) {
		if (Array.isArray(answer)) return answer.filter((photo) => !this.changed(photo.image));
		return answer.photo && this.changed(answer.photo.image) ? { ...answer, photo: null } : answer;
	}
}
