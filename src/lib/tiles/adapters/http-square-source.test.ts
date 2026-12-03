import { describe, expect, it } from 'vitest';
import { describeSquareSource } from '../square-source.contract.ts';
import { HttpSquareSource, type Fetch } from './http-square-source.ts';
import { squareKey, type HeldSquare } from './in-memory-square-source.ts';

const SERVER = 'https://tiles.example';
const CURRENT = { name: 'routing-20261201-11', generation: 1, zoom: 12 };
const NEXT = { name: 'routing-20261208-00', generation: 1, zoom: 12 };
const KOENIGSSEE = { zoom: 12, x: 2195, y: 1428 };
const FILE = Uint8Array.of(0x4f, 0x48, 0x47, 0x53, 1, 0, 1, 7);
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function manifest(revision: number, routing: readonly object[]): object {
	return { version: 1, revision, routing };
}

function tilePath(archive: { readonly name: string }, x = KOENIGSSEE.x): string {
	return `${archive.name}/12/${String(x)}/${String(KOENIGSSEE.y)}.bin`;
}

function json(value: unknown): Response {
	return new Response(JSON.stringify(value), { status: 200 });
}

/** A request the server never answers, which fails as `fetch` does once its signal gives up. */
function unanswered(init: RequestInit | undefined): Promise<Response> {
	return new Promise((_, reject) => {
		init?.signal?.addEventListener('abort', () => {
			reject(new DOMException('The request timed out.', 'TimeoutError'));
		});
	});
}

/**
 * Settles once every reader has gone as far as it can without another
 * answer from the server. Not a sleep: it waits no time, only for the
 * promises that can settle to have settled.
 */
function settled(): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, 0);
	});
}

/**
 * The tile server as the page sees it. `answer` gives the response to a
 * path, each time it is asked; `hold` keeps every tile's request out until a
 * suite lets it go.
 */
class StandInServer {
	readonly asked: string[] = [];
	readonly inits: (RequestInit | undefined)[] = [];
	/** The most tile requests that were out at once. */
	mostOut = 0;
	readonly #answer: (path: string, init?: RequestInit) => Response | Promise<Response>;
	readonly #held: { path: string; release: () => void }[] = [];
	readonly #arrivals: { count: number; arrived: () => void }[] = [];
	#out = 0;
	#tilesAsked = 0;
	hold = false;

	constructor(answer: (path: string, init?: RequestInit) => Response | Promise<Response>) {
		this.#answer = answer;
	}

	readonly fetch: Fetch = async (url, init) => {
		const path = url.slice(SERVER.length + 1);
		this.asked.push(path);
		this.inits.push(init);
		if (path === 'manifest.json') return this.#answer(path, init);
		this.#out += 1;
		this.mostOut = Math.max(this.mostOut, this.#out);
		this.#tilesAsked += 1;
		for (const waiter of this.#arrivals) if (this.#tilesAsked >= waiter.count) waiter.arrived();
		try {
			if (this.hold) {
				const { promise, resolve } = Promise.withResolvers<undefined>();
				this.#held.push({ path, release: () => resolve(undefined) });
				await promise;
			}
			return await this.#answer(path);
		} finally {
			this.#out -= 1;
		}
	};

	/** Settles once `count` tiles in all have been asked for. */
	tilesAsked(count: number): Promise<void> {
		const { promise, resolve } = Promise.withResolvers<undefined>();
		if (this.#tilesAsked >= count) return Promise.resolve();
		this.#arrivals.push({ count, arrived: () => resolve(undefined) });
		return promise;
	}

	/** Lets the request held longest go. */
	releaseOne(): void {
		this.#held.shift()?.release();
	}

	timesAsked(path: string): number {
		return this.asked.filter((asked) => asked === path).length;
	}
}

/** A server listing `listed` that answers with `squares`, by `squareKey`: 204 where it has none. */
function serverHolding(
	squares: Readonly<Record<string, HeldSquare>>,
	listed = CURRENT
): StandInServer {
	return new StandInServer((path) => {
		if (path === 'manifest.json') return json(manifest(14, [listed]));
		const [archive, zoom, x, file] = path.split('/');
		const y = file?.replace('.bin', '');
		if (archive !== listed.name) return new Response('', { status: 410 });
		const held = squares[squareKey('routing', { zoom: Number(zoom), x: Number(x), y: Number(y) })];
		if (held === undefined) return new Response(null, { status: 204 });
		if (held === 'unavailable') return new Response('', { status: 503 });
		return new Response(held.slice(), { status: 200 });
	});
}

class Clock {
	time = 1_800_000_000_000;
	readonly now = () => this.time;
}

function sourceOn(server: StandInServer, clock = new Clock()): HttpSquareSource {
	return new HttpSquareSource({ fetch: server.fetch, server: SERVER, now: clock.now });
}

describeSquareSource('HttpSquareSource', (squares) => sourceOn(serverHolding(squares)));

describe('HttpSquareSource', () => {
	it('asks the archive the manifest names for the tile at its zoom, column and row', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({
			status: 'found',
			file: FILE
		});
		expect(server.asked).toEqual(['manifest.json', tilePath(CURRENT)]);
	});

	it('keeps time by the clock on the wall when given none', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });
		const source = new HttpSquareSource({ fetch: server.fetch, server: SERVER });

		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
		expect(server.timesAsked('manifest.json')).toBe(1);
	});

	it('reads the manifest once for every square asked for meanwhile', async () => {
		const server = serverHolding({});
		const source = sourceOn(server);

		await Promise.all(
			[2195, 2196, 2197].map((x) => source.square('routing', { ...KOENIGSSEE, x }))
		);
		await source.square('routing', KOENIGSSEE);

		expect(server.timesAsked('manifest.json')).toBe(1);
	});

	it('reads the manifest again an hour after it was read, and not before', async () => {
		const server = serverHolding({});
		const clock = new Clock();
		const source = sourceOn(server, clock);

		await source.square('routing', KOENIGSSEE);
		clock.time += HOUR - 1;
		await source.square('routing', KOENIGSSEE);
		expect(server.timesAsked('manifest.json')).toBe(1);

		clock.time += 1;
		await source.square('routing', KOENIGSSEE);
		expect(server.timesAsked('manifest.json')).toBe(2);
	});

	it.each([404, 429, 500, 503, 206])('reads a %d as unavailable', async (status) => {
		const server = new StandInServer((path) =>
			path === 'manifest.json' ? json(manifest(14, [CURRENT])) : new Response('', { status })
		);

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
	});

	it('reads a request that never arrived as unavailable', async () => {
		const server = new StandInServer((path) =>
			path === 'manifest.json' ? json(manifest(14, [CURRENT])) : Promise.reject(new TypeError())
		);

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
	});

	it('reads an answer cut off on the way as unavailable', async () => {
		const server = new StandInServer((path) => {
			if (path === 'manifest.json') return json(manifest(14, [CURRENT]));
			const response = new Response(FILE);
			response.arrayBuffer = () => Promise.reject(new TypeError('the connection dropped'));
			return response;
		});

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
	});

	it.each([
		['a list of no archives', manifest(14, [])],
		['no list of the set', { version: 1, revision: 14 }],
		['another version', { ...manifest(14, [CURRENT]), version: 2 }],
		['only another generation', manifest(14, [{ ...CURRENT, generation: 2 }])]
	])('asks for no tile when the manifest has %s', async (_, listing) => {
		const server = new StandInServer(() => json(listing));

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
		expect(server.asked).toEqual(['manifest.json']);
	});

	it('asks the first archive of the list this build reads', async () => {
		const later = { name: 'routing-20261215-00', generation: 2, zoom: 12 };
		const server = new StandInServer((path) =>
			path === 'manifest.json'
				? json(manifest(14, [later, CURRENT]))
				: new Response(null, { status: 204 })
		);

		await sourceOn(server).square('routing', KOENIGSSEE);

		expect(server.asked.at(-1)).toBe(tilePath(CURRENT));
	});

	it.each([
		['a status that is no list', () => new Response('', { status: 500 })],
		['a list that is no JSON', () => new Response('<html>', { status: 200 })],
		['a list with no revision', () => json({ version: 1, routing: [CURRENT] })],
		['a request that never arrived', () => Promise.reject(new TypeError('offline'))]
	])(
		'reads the squares as unavailable after %s, and reads the manifest again a minute later',
		async (_, failed) => {
			let reads = 0;
			const server = new StandInServer((path) => {
				if (path !== 'manifest.json') return new Response(FILE);
				reads += 1;
				return reads === 1 ? failed() : json(manifest(14, [CURRENT]));
			});
			const clock = new Clock();
			const source = sourceOn(server, clock);

			expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
			clock.time += MINUTE - 1;
			expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
			clock.time += 1;
			expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
			expect(server.timesAsked('manifest.json')).toBe(2);
		}
	);

	it('answers a reader that gives up while the manifest is read at once, and reads on for the reader still waiting', async () => {
		const listing = Promise.withResolvers<Response>();
		const server = new StandInServer((path) =>
			path === 'manifest.json' ? listing.promise : new Response(FILE)
		);
		const source = sourceOn(server);
		const givenUp = new AbortController();

		const abandoned = source.square('routing', KOENIGSSEE, givenUp.signal);
		const waiting = source.square('routing', KOENIGSSEE);
		givenUp.abort();

		expect(await abandoned).toEqual({ status: 'unavailable' });
		listing.resolve(json(manifest(14, [CURRENT])));
		expect(await waiting).toEqual({ status: 'found', file: FILE });
		expect(server.timesAsked('manifest.json')).toBe(1);
	});

	it('gives up a read of the manifest that takes too long, and reads it again a minute later', async () => {
		let reads = 0;
		const server = new StandInServer((path, init) => {
			if (path !== 'manifest.json') return new Response(FILE);
			reads += 1;
			return reads === 1 ? unanswered(init) : json(manifest(14, [CURRENT]));
		});
		const clock = new Clock();
		const source = new HttpSquareSource({
			fetch: server.fetch,
			server: SERVER,
			now: clock.now,
			manifestTimeout: 1
		});

		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
		clock.time += MINUTE;
		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
	});

	it('keeps the manifest it holds over one of an earlier revision', async () => {
		let reads = 0;
		const server = new StandInServer((path) => {
			if (path !== 'manifest.json') return new Response(null, { status: 204 });
			reads += 1;
			return json(reads === 1 ? manifest(14, [CURRENT]) : manifest(13, [NEXT]));
		});
		const clock = new Clock();
		const source = sourceOn(server, clock);

		await source.square('routing', KOENIGSSEE);
		clock.time += HOUR;
		await source.square('routing', KOENIGSSEE);

		expect(server.timesAsked('manifest.json')).toBe(2);
		expect(server.asked.at(-1)).toBe(tilePath(CURRENT));
	});

	it('asks the archive the manifest names now for a square of one it has retired', async () => {
		let listing = manifest(14, [CURRENT]);
		const server = new StandInServer((path) => {
			if (path === 'manifest.json') return json(listing);
			if (path === tilePath(NEXT)) return new Response(FILE);
			return new Response('', { status: 410 });
		});
		const clock = new Clock();
		const source = sourceOn(server, clock);
		await source.square('routing', KOENIGSSEE);
		listing = manifest(15, [NEXT, CURRENT]);
		clock.time += MINUTE;

		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'found', file: FILE });
		expect(server.asked.slice(-3)).toEqual([tilePath(CURRENT), 'manifest.json', tilePath(NEXT)]);
		expect(server.inits.at(-2)).toMatchObject({ cache: 'no-cache' });
	});

	it('asks every square of a read again of the next archive when one of them is retired, so all are one build’s', async () => {
		const east = KOENIGSSEE.x + 1;
		const newer = Uint8Array.of(0x4f, 0x48, 0x47, 0x53, 1, 0, 1, 9);
		let listing = manifest(14, [CURRENT]);
		const server = new StandInServer((path) => {
			if (path === 'manifest.json') return json(listing);
			// The browser still has the old archive's square over the Königssee; the one east of it is gone.
			if (path === tilePath(CURRENT)) return new Response(FILE);
			if (path.startsWith(`${NEXT.name}/`)) return new Response(newer);
			return new Response('', { status: 410 });
		});
		const clock = new Clock();
		const source = sourceOn(server, clock);
		await source.square('routing', KOENIGSSEE);
		listing = manifest(15, [NEXT]);
		clock.time += MINUTE;

		const read = await source.squares('routing', [KOENIGSSEE, { ...KOENIGSSEE, x: east }]);

		expect(read).toEqual([
			{ status: 'found', file: newer },
			{ status: 'found', file: newer }
		]);
		expect(server.asked).toContain(tilePath(NEXT));
		expect(server.asked).toContain(tilePath(NEXT, east));
	});

	it('reads every square of a read as unavailable when one is retired and the manifest names no other archive', async () => {
		const east = KOENIGSSEE.x + 1;
		const server = new StandInServer((path) => {
			if (path === 'manifest.json') return json(manifest(14, [CURRENT]));
			return path === tilePath(CURRENT) ? new Response(FILE) : new Response('', { status: 410 });
		});

		expect(
			await sourceOn(server).squares('routing', [KOENIGSSEE, { ...KOENIGSSEE, x: east }])
		).toEqual([{ status: 'unavailable' }, { status: 'unavailable' }]);
	});

	it('reads a retired archive the manifest still names as unavailable, and does not read it again at once', async () => {
		const server = new StandInServer((path) =>
			path === 'manifest.json' ? json(manifest(14, [CURRENT])) : new Response('', { status: 410 })
		);

		expect(await sourceOn(server).square('routing', KOENIGSSEE)).toEqual({
			status: 'unavailable'
		});
		expect(server.asked).toEqual(['manifest.json', tilePath(CURRENT)]);
	});

	it('reads a square the next archive has retired too as unavailable', async () => {
		let listing = manifest(14, [CURRENT]);
		const server = new StandInServer((path) =>
			path === 'manifest.json' ? json(listing) : new Response('', { status: 410 })
		);
		const clock = new Clock();
		const source = sourceOn(server, clock);
		await source.square('routing', KOENIGSSEE);
		listing = manifest(15, [NEXT]);
		clock.time += MINUTE;

		expect(await source.square('routing', KOENIGSSEE)).toEqual({ status: 'unavailable' });
		expect(server.asked.at(-1)).toBe(tilePath(NEXT));
	});

	it('asks once for a tile two readers want at the same time', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });
		const source = sourceOn(server);

		const [first, second] = await Promise.all([
			source.square('routing', KOENIGSSEE),
			source.square('routing', KOENIGSSEE)
		]);

		expect(first).toEqual({ status: 'found', file: FILE });
		expect(second).toEqual(first);
		expect(server.timesAsked(tilePath(CURRENT))).toBe(1);
	});

	it('has no more than eight requests out at a time', async () => {
		const server = serverHolding({});
		server.hold = true;
		const source = sourceOn(server);

		const answers = Promise.all(
			Array.from({ length: 12 }, (_, index) =>
				source.square('routing', { ...KOENIGSSEE, x: 2000 + index })
			)
		);
		await server.tilesAsked(8);
		for (let released = 0; released < 12; released += 1) {
			server.releaseOne();
			await server.tilesAsked(Math.min(9 + released, 12));
		}

		expect(await answers).toHaveLength(12);
		expect(server.mostOut).toBe(8);
	});

	it('answers a reader that gives up at once, and goes on asking for the reader still waiting', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });
		server.hold = true;
		const source = sourceOn(server);
		const givenUp = new AbortController();

		const abandoned = source.square('routing', KOENIGSSEE, givenUp.signal);
		const waiting = source.square('routing', KOENIGSSEE);
		await server.tilesAsked(1);
		givenUp.abort();

		expect(await abandoned).toEqual({ status: 'unavailable' });
		server.releaseOne();
		expect(await waiting).toEqual({ status: 'found', file: FILE });
		expect(server.inits.at(-1)?.signal?.aborted).toBe(false);
	});

	it('calls off a request every reader gave up on', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });
		server.hold = true;
		const source = sourceOn(server);
		const givenUp = new AbortController();

		const abandoned = source.square('routing', KOENIGSSEE, givenUp.signal);
		await server.tilesAsked(1);
		givenUp.abort();

		expect(await abandoned).toEqual({ status: 'unavailable' });
		expect(server.inits.at(-1)?.signal?.aborted).toBe(true);
		server.releaseOne();
	});

	it('never asks for a square given up on while it waited its turn', async () => {
		const server = serverHolding({});
		server.hold = true;
		const source = sourceOn(server);
		const givenUp = new AbortController();
		const out = Array.from({ length: 8 }, (_, index) =>
			source.square('routing', { ...KOENIGSSEE, x: 2000 + index })
		);
		await server.tilesAsked(8);
		const abandoned = source.square('routing', { ...KOENIGSSEE, x: 3000 }, givenUp.signal);
		const next = source.square('routing', { ...KOENIGSSEE, x: 3001 });
		// Both in line behind the eight out before the first gives up.
		await settled();

		givenUp.abort();
		server.hold = false;
		for (let released = 0; released < 8; released += 1) server.releaseOne();
		await Promise.all([...out, next]);
		await settled();

		expect(await abandoned).toEqual({ status: 'unavailable' });
		expect(server.asked).not.toContain(tilePath(CURRENT, 3000));
		expect(server.asked).toContain(tilePath(CURRENT, 3001));
	});

	it('asks nothing for a reader that has given up before asking', async () => {
		const server = serverHolding({ 'routing/12/2195/1428': FILE });

		await sourceOn(server).square('routing', KOENIGSSEE, AbortSignal.abort());

		expect(server.asked).toEqual(['manifest.json']);
	});
});
