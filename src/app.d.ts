// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			listEntry?: number;
			trailId?: number;
			fromMap?: boolean;
			fromTrails?: boolean;
			fromLibrary?: boolean;
			editingTrail?: boolean;
		}
		// interface Platform {}
	}
}

export {};
