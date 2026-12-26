import { openLanguage } from '#lib/app/catalogs.ts';
// The page is drawn in the browser. The Worker writes a shared hike's
// link-preview tags into the one page it serves, and renders nothing else.
export const ssr = false;
export const prerender = false;

export async function load() {
	return {
		language: await openLanguage(
			navigator.languages.length ? navigator.languages : [navigator.language]
		)
	};
}
