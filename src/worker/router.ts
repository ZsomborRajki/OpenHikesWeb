//
// What the Worker does with each request that reaches it: a shared hike's
// document at /api/hikes/<id>, read by the page and written by the Android
// app, a link's page at /<id> and its editor's at /<id>/edit, and everything
// else handed to the site's static files, the page's shell among them.
// `wrangler.jsonc` sends the built files under /_app/ and /map/ straight to
// them, without the Worker.
//

import { isLinkId } from '#lib/hikes/share-document.ts';
import { readHike, type HikeAnswer, type ReaderDependencies } from './hike-reader.ts';
import { withHikePreview, withSitePreview } from './link-preview.ts';
import { writeLink, type WriteAnswer, type WriterDependencies } from './link-writer.ts';

/** The site's static files, as Cloudflare's assets binding serves them. */
export interface StaticFiles {
	fetch(request: Request): Promise<Response>;
}

export interface RouterDependencies extends ReaderDependencies, WriterDependencies {
	readonly files: StaticFiles;
}

const API_PREFIX = '/api/hikes/';
/** What follows a link to edit its hike. */
const EDIT_SUFFIX = '/edit';

/** Headers on everything the Worker writes itself. The page's script policy is in its own meta tag. */
const SECURITY_HEADERS = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'content-security-policy': "frame-ancestors 'none'"
};

export async function route(request: Request, dependencies: RouterDependencies): Promise<Response> {
	const url = new URL(request.url);
	const isRead = request.method === 'GET' || request.method === 'HEAD';
	if (url.pathname.startsWith(API_PREFIX)) {
		const id = url.pathname.slice(API_PREFIX.length);
		if (isRead) {
			return documentResponse(
				isLinkId(id) ? await readHike(id, dependencies) : { status: 'notFound' }
			);
		}
		if (request.method === 'PUT' || request.method === 'DELETE') {
			return writeResponse(await writeLink(id, request, dependencies));
		}
		return new Response(null, {
			status: 405,
			headers: { allow: 'GET, HEAD, PUT, DELETE', ...SECURITY_HEADERS }
		});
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
		return linkPage(link, await readHike(id, dependencies), dependencies.files);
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

/**
 * The document, checked and written again, or why there is none, as the
 * page's source reads it. Never kept by the browser: the edge keeps a hike
 * for five minutes, and a browser keeping it after that would show a link
 * its sender has stopped for longer than `hike-reader.ts` promises.
 */
function documentResponse(answer: HikeAnswer): Response {
	switch (answer.status) {
		case 'found':
			return json(200, JSON.stringify(answer.document));
		case 'notFound':
			return json(404, '{"problem":"notFound"}');
		case 'unreadable':
			return json(502, '{"problem":"unreadable"}');
		case 'unavailable':
			return json(503, '{"problem":"unavailable"}', {
				'retry-after': String(answer.retryAfterSeconds)
			});
	}
}

/** What a write came to, for the app that sent it: its status says it, and a refusal says why. */
function writeResponse({ status, problem, retryAfterSeconds }: WriteAnswer): Response {
	const headers: Record<string, string> =
		retryAfterSeconds === undefined ? {} : { 'retry-after': String(retryAfterSeconds) };
	return problem === undefined
		? new Response(null, { status, headers: { 'cache-control': 'no-store', ...SECURITY_HEADERS } })
		: json(status, JSON.stringify({ problem }), headers);
}

function json(status: number, body: string, headers: Record<string, string> = {}): Response {
	return new Response(body, {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			...SECURITY_HEADERS,
			...headers
		}
	});
}

/** The single-page app's shell, named for the hike, which the page then asks the API for. */
async function linkPage(url: URL, answer: HikeAnswer, files: StaticFiles): Promise<Response> {
	const shell = await files.fetch(new Request(new URL('/', url)));
	const html = await shell.text();
	const page =
		answer.status === 'found'
			? withHikePreview(html, answer.hike, url)
			: withSitePreview(html, url);
	return new Response(page, {
		status: answer.status === 'notFound' ? 404 : 200,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-cache',
			// A link is shared with someone, not published: it stays out of search.
			'x-robots-tag': 'noindex',
			...SECURITY_HEADERS
		}
	});
}
