import { describe, expect, it } from 'vitest';
import { WALK_ID, WALK_TEXT } from '../hike.fixtures.ts';
import { describeSharedHikeSource } from '../shared-hike-source.contract.ts';
import { HttpSharedHikeSource, type Fetch } from './http-shared-hike-source.ts';

/** The Worker's API as the page sees it: a document for an id it holds, 404 otherwise. */
function workerHolding(documents: Readonly<Record<string, string>>): Fetch {
	return (url) => {
		const id = url.replace('/api/hikes/', '');
		const text = documents[id];
		return Promise.resolve(
			text === undefined
				? new Response('{"problem":"notFound"}', { status: 404 })
				: new Response(text, { status: 200 })
		);
	};
}

function answering(status: number, body = ''): Fetch {
	return () => Promise.resolve(new Response(body, { status }));
}

describeSharedHikeSource(
	'HttpSharedHikeSource',
	(documents) => new HttpSharedHikeSource(workerHolding(documents))
);

describe('HttpSharedHikeSource', () => {
	it('asks the site’s own Worker for the link', async () => {
		const asked: string[] = [];
		const source = new HttpSharedHikeSource((url) => {
			asked.push(url);
			return Promise.resolve(new Response(WALK_TEXT));
		});

		await source.load(WALK_ID);

		expect(asked).toEqual([`/api/hikes/${WALK_ID}`]);
	});

	it('never asks for an address that is no link', async () => {
		const source = new HttpSharedHikeSource(() => Promise.reject(new Error('asked')));

		expect(await source.load('hike/../../secrets')).toEqual({ ok: false, problem: 'notFound' });
	});

	it.each([
		[502, 'unreadable'],
		[503, 'unavailable'],
		[500, 'unavailable'],
		[429, 'unavailable']
	])('reads a %d as %s', async (status, problem) => {
		const source = new HttpSharedHikeSource(answering(status));

		expect(await source.load(WALK_ID)).toEqual({ ok: false, problem });
	});

	it('reads a 200 that is no document as unreadable', async () => {
		const source = new HttpSharedHikeSource(answering(200, '<html>not here</html>'));

		expect(await source.load(WALK_ID)).toEqual({ ok: false, problem: 'unreadable' });
	});

	it('reads a request that never arrived as unavailable', async () => {
		const source = new HttpSharedHikeSource(() => Promise.reject(new TypeError('offline')));

		expect(await source.load(WALK_ID)).toEqual({ ok: false, problem: 'unavailable' });
	});

	it('reads an answer cut off on the way as unavailable', async () => {
		const response = new Response(WALK_TEXT);
		response.text = () => Promise.reject(new TypeError('the connection dropped'));
		const source = new HttpSharedHikeSource(() => Promise.resolve(response));

		expect(await source.load(WALK_ID)).toEqual({ ok: false, problem: 'unavailable' });
	});
});
