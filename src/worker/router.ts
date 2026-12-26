//
// What the Worker does with each request that reaches it: a shared hike's
// document at /api/hikes/<id>, read by the page and written by the Android
// app, names and weather, Wikimedia photographs and extracts, a link's page
// at /<id> and its editor's at /<id>/edit, and everything
// else handed to the site's static files, the page's shell among them.
// `wrangler.jsonc` sends the built files under /_app/ and /map/ straight to
// them, without the Worker.
//

import { isLinkId } from '#lib/hikes/share-document.ts';
import { apiResponse, SECURITY_HEADERS, ApiTable } from './api.ts';
import { spend } from './budget.ts';
import { hikeApi, hikeDependencies, openHikes, type HikeDependencies } from './hike-api.ts';
import { readHike, type HikeAnswer } from './hike-reader.ts';
import { withHikePreview, withSitePreview } from './link-preview.ts';
import { openPhotos, openPlaces } from './wikimedia-api.ts';
import { openWeather } from './weather-api.ts';
import { openSearch } from './search-api.ts';

/** The site's static files, as Cloudflare's assets binding serves them. */
export interface StaticFiles {
	fetch(request: Request): Promise<Response>;
}

export interface RouterDependencies extends Omit<HikeDependencies, 'reads'> {
	readonly files: StaticFiles;
}

const API_PREFIX = '/api/';
/** What follows a link to edit its hike. */
const EDIT_SUFFIX = '/edit';

const HIKES = 'hikes';
const endpoints = new ApiTable()
	.add(HIKES, openHikes)
	.add('search', openSearch)
	.add('photos', openPhotos)
	.add('places', openPlaces)
	.add('weather', openWeather);

export type WorkerRuntime = Parameters<typeof endpoints.bind>[0] & { readonly files: StaticFiles };

export async function route(
	request: Request,
	dependencies: RouterDependencies | WorkerRuntime
): Promise<Response> {
	const hikes = () =>
		'bindings' in dependencies
			? hikeDependencies(dependencies)
			: { ...dependencies, reads: dependencies.limiter };

	const url = new URL(request.url);
	const isRead = request.method === 'GET' || request.method === 'HEAD';

	if (url.pathname.startsWith(API_PREFIX)) {
		const table =
			'bindings' in dependencies
				? endpoints.bind(dependencies)
				: new Map([[HIKES, () => hikeApi(hikes())]]);
		return apiResponse(request, url.pathname.slice(API_PREFIX.length), table);
	}
	// A link id holds no slash, so a path that is one is a link and nothing deeper.
	const segment = url.pathname.slice(1);
	// The same link with a slash after it would reach the page as a static
	// path, past its title and its noindex, so it is sent to the link itself.
	if (isRead && segment.endsWith('/') && isLinkId(segment.slice(0, -1))) {
		return new Response(null, {
			status: 301,
			headers: { location: `/${segment.slice(0, -1)}${url.search}`, ...SECURITY_HEADERS }
		});
	}
	const id = isRead ? hikeOfPage(segment) : null;
	if (id !== null) {
		// The page as the app hands its link out, whatever scheme or tracking a visit arrived with.
		const link = new URL(url.pathname, `https://${url.host}`);
		// Preview URLs must not provide a second way around the read limit.
		const reader = hikes();
		const refusal = await spend(request, reader.reads);
		const answer = refusal === null ? await readHike(id, reader) : null;
		return linkPage(link, answer, dependencies.files);
	}
	return dependencies.files.fetch(request);
}

/**
 * The link whose hike the page at `segment` shows, or `null` for a page of
 * no hike: the link itself, and its editor, which a messenger previews as
 * the hike it edits.
 */
function hikeOfPage(segment: string): string | null {
	const id = segment.endsWith(EDIT_SUFFIX) ? segment.slice(0, -EDIT_SUFFIX.length) : segment;
	return isLinkId(id) ? id : null;
}

/** The single-page app's shell, named for the hike, which the page then asks the API for. */
async function linkPage(
	url: URL,
	answer: HikeAnswer | null,
	files: StaticFiles
): Promise<Response> {
	const shell = await files.fetch(new Request(new URL('/', url)));
	const html = await shell.text();
	const page =
		answer?.status === 'found'
			? withHikePreview(html, answer.hike, url)
			: withSitePreview(html, url);
	return new Response(page, {
		status: answer?.status === 'notFound' ? 404 : 200,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-cache',
			// A link is shared with someone, not published: it stays out of search.
			'x-robots-tag': 'noindex',
			...SECURITY_HEADERS
		}
	});
}
