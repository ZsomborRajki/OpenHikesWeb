import { publication, publicID } from '#lib/trails/published/publication.ts';
import { readCommunity } from './reader.ts';

function escape(text: string) {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

function head(shell: string, path: string, value: ReturnType<typeof publication>) {
	const title = escape(value.listing.title + ' · OpenHikes');
	const description = escape(
		'A hike by ' +
			(value.listing.authorName || 'Anonymous') +
			(value.listing.hikeDate ? ' · ' + value.listing.hikeDate : '')
	);
	const canonical = 'https://openhikes.app' + path;
	const tags = `<title>${title}</title>
 <meta name="description" content="${description}">
 <meta property="og:title" content="${title}">
 <meta property="og:description" content="${description}">
 <meta property="og:url" content="${canonical}">
 <meta property="og:type" content="article">
 <link rel="canonical" href="${canonical}">`;
	if (!shell.includes('<title>OpenHikes</title>') || !shell.includes('</head>'))
		throw new Error('Unexpected shell');
	return shell
		.replace(/<meta\s+name="description"[^>]*>/, '')
		.replace('<title>OpenHikes</title>', () => tags);
}

function page(status: number, body: string | null = null) {
	return new Response(body, {
		status,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'private, no-store',
			'referrer-policy': 'no-referrer',
			'x-content-type-options': 'nosniff',
			'x-robots-tag': status === 200 ? 'index, follow' : 'noindex, nofollow'
		}
	});
}

// Standalone staged route. Never ask the private-link Worker for a shell,
// forward query strings, or return an indexable fallback on a failed read.
export async function publishedPage(
	request: Request,
	edge: Parameters<typeof readCommunity>[0],
	shell: () => Promise<string>
) {
	try {
		const url = new URL(request.url);
		const key = /^\/community\/([^/]+)$/.exec(url.pathname)?.[1];
		const id = key && publicID(key);
		if (!id || url.search || url.hash) return page(404);
		if (request.method !== 'GET' && request.method !== 'HEAD') return page(405);
		const html = await shell();
		const target = new URL('/api/community/v1/hikes/' + encodeURIComponent(id), url);
		const response = await readCommunity(
			edge,
			new Request(target, {
				headers: { 'cf-connecting-ip': request.headers.get('cf-connecting-ip') ?? '' }
			})
		);
		if (!response.ok) return page(response.status);
		const value = publication(id, await response.json());
		const document = head(html, url.pathname, value);
		return page(200, request.method === 'HEAD' ? null : document);
	} catch {
		return page(503);
	}
}
