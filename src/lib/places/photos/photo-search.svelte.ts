import { SvelteMap } from 'svelte/reactivity';

// The fragment also names a list opened without asking for photos. Only
// remember explicit searches in this page, including ones started on Home.
export class PhotoSearch {
	readonly #asked = new SvelteMap<string, object>();
	request(fragment: string) {
		const key = areaKey(fragment);
		this.#asked.delete(key);
		this.#asked.set(key, {});
		if (this.#asked.size > 8) this.#asked.delete(this.#asked.keys().next().value ?? '');
	}
	requested(fragment: string) {
		return this.#asked.get(areaKey(fragment));
	}
}
function areaKey(fragment: string) {
	return fragment.split('&')[0] ?? '';
}
