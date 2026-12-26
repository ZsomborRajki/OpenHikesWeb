import { body } from '../intake/intake.ts';
import { Problem } from '../intake/parts.ts';
import { reviewer, type Access } from './access.ts';
import { claim, decline, CleanupPending, remove, type Review } from './decisions.ts';
import { page, published, queue, reviewPage } from './page.ts';
import { publish, selection } from './publish.ts';
import { openReview, upload } from './upload.ts';

export interface Host extends Review {
	origin: string;
	access: Access;
	asset(path: string): Response;
}

async function get(env: Host, path: string) {
	if (['/review.css', '/tokens.css', '/history.js'].includes(path)) return env.asset(path);
	if (path === '/published') return published(env);
	if (path === '/') {
		return queue(env);
	}
	const review = /^\/review\/(web-[a-f0-9]{64})$/.exec(path);
	if (review?.[1]) {
		const response = await reviewPage(await upload(env, review[1]), env);
		await openReview(env, review[1]);
		return response;
	}
	const photo = /^\/photo\/(web-[a-f0-9]{64})\/(\d{1,2})\/([a-f0-9]{64})$/.exec(path);
	if (photo?.[1]) {
		const draft = await upload(env, photo[1]);
		if (draft.proof !== photo[3]) throw new Problem(409);
		const bytes = await draft.read(Number(photo[2]));
		await openReview(env, photo[1]);
		return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/jpeg' } });
	}
	throw new Problem(404);
}

async function post(env: Host, request: Request, path: string, actor: string) {
	if (request.headers.get('Origin') !== env.origin) throw new Problem(403);
	if (request.headers.get('Content-Type') !== 'application/x-www-form-urlencoded')
		throw new Problem(400);
	const removal = /^\/remove\/(web-[a-f0-9]{32})$/.exec(path);
	if (removal?.[1]) {
		if (new TextDecoder().decode(await body(request, 64)) !== 'confirm=remove')
			throw new Problem(400);
		await remove(env, removal[1], actor);
		return new Response(null, { status: 303, headers: { Location: '/published' } });
	}
	return decide(env, request, path, actor);
}
async function decide(env: Host, request: Request, path: string, actor: string) {
	const match = /^\/review\/(web-[a-f0-9]{64})\/(publish|decline)$/.exec(path);
	const id = match?.[1];
	if (!id) throw new Problem(404);
	const draft = await upload(env, id);
	const form = new URLSearchParams(
		new TextDecoder('utf-8', { fatal: true }).decode(await body(request, 4096))
	);
	const allowed = match[2] === 'publish' ? ['title', 'photo', 'proof'] : ['proof'];
	if (
		[...form.keys()].some((k) => !allowed.includes(k)) ||
		form.getAll('title').length > 1 ||
		form.getAll('proof').length !== 1
	)
		throw new Problem(400);
	if (form.get('proof') !== draft.proof) throw new Problem(409);
	if (match[2] === 'publish') {
		const choice = await selection(draft, form);
		await publish(env, await claim(env, id, actor), choice);
	} else await decline(env, await claim(env, id, actor));
	return new Response(null, { status: 303, headers: { Location: '/' } });
}

async function handle(request: Request, env: Host) {
	const url = new URL(request.url);
	if (url.origin !== env.origin || url.search) throw new Problem(403);
	const actor = await reviewer(request, env.access, env.now).catch(() => null);
	if (!actor) throw new Problem(403);
	if (request.method === 'GET') return get(env, url.pathname);
	if (request.method === 'POST') return post(env, request, url.pathname, actor);
	throw new Problem(405);
}

export async function review(request: Request, env: Host) {
	let response;
	try {
		response = await handle(request, env);
	} catch (error) {
		const status = error instanceof Problem ? error.status : 503;
		response =
			error instanceof CleanupPending
				? page(
						'Decision recorded',
						'<p>Cleanup is pending. The decision is final. Don’t submit it again. Check the published list for the current status. The sender’s status may take longer to update.</p>',
						503
					)
				: status === 403
					? new Response(null, { status })
					: page(
							'Review unavailable',
							status === 400
								? '<p>Check the title and photo selection. A photo contribution needs at least one photo.</p>'
								: status === 424
									? '<p>A photo is missing or damaged. Reload the upload before publishing.</p>'
									: '<p>Check the queue and published list before retrying. An interrupted review may take six minutes to reopen.</p>',
							status
						);
	}
	response.headers.set('Cache-Control', 'private, no-store');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Robots-Tag', 'noindex, nofollow');
	response.headers.set('Referrer-Policy', 'same-origin');
	response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
	response.headers.set(
		'Content-Security-Policy',
		"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; worker-src 'none'"
	);
	return response;
}
