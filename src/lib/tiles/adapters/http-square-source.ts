//
// The pre-built squares from the OpenHikes tile server, asked for as the iOS
// app asks (SquareArchiveServer.swift): the manifest says which archive of a
// set to read, and each square is one tile of it.
//
// - The manifest is read the first time a square is asked for, and again an
//   hour after each read. Until one has been read, a failed read is tried
//   again a minute later: the site bundles no list of its own to fall back
//   on, as the app does.
// - A 410 is an archive retired since the manifest was read. The manifest is
//   read again at once, past the browser's cache and at most once a minute,
//   and every square asked for together is asked once more of the archive it
//   names now, not only the retired one, as the app asks
//   (SquareArchiveServer.swift:242-262): squares the browser still had from
//   the old archive would otherwise be merged with the new one's.
// - A manifest older than the one held, by its revision, is not taken.
// - A read of the manifest is every reader's, and goes on when one gives up,
//   as the app's does; the reader stops waiting at once. A read that has not
//   finished in 30 seconds is given up, so a stalled one holds up no square
//   for longer than the app would wait on it.
// - Requests for one tile share one answer, and no more than eight are out
//   at a time.
// - The browser's cache keeps the tiles (a day, as the server says). The
//   site keeps nothing of its own.
//

import type { SquareOutcome, SquareSource } from '../square-source.ts';
import {
	squareListingIn,
	squarePath,
	type SquareListing,
	type SquareSet,
	type SquareTile
} from '../tile-manifest.ts';

/** `fetch`, or a stand-in for it. */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** How long a read of the manifest is trusted (VectorTileArchives.swift:102). */
const READ_INTERVAL_MS = 60 * 60 * 1000;
/** How soon after a read it may be read again for a retired archive (VectorTileArchives.swift:106). */
const RETIRED_READ_INTERVAL_MS = 60 * 1000;
/** How many squares are asked for at once (SquareArchiveServer.swift:169). */
const CONCURRENT_REQUESTS = 8;
/**
 * How long a read of the manifest may take: the app's limit on a request to
 * the routing archive that has gone quiet (TrailGraphSquareLibrary.swift:104).
 * A manifest is a few kilobytes, so the page holds the whole read to it.
 */
const MANIFEST_TIMEOUT_MS = 30 * 1000;

const OK = 200;
const NO_CONTENT = 204;
const GONE = 410;

type Answer = SquareOutcome | { readonly status: 'retired' };

const UNAVAILABLE: SquareOutcome = { status: 'unavailable' };
const ABSENT: SquareOutcome = { status: 'absent' };

/** One request out, and how many readers still wait on it. */
interface Request {
	readonly answer: Promise<Answer>;
	readonly controller: AbortController;
	waiting: number;
}

export interface HttpSquareSourceOptions {
	readonly fetch: Fetch;
	/** The tile server, with no slash at the end. */
	readonly server: string;
	/** Milliseconds since the epoch: `Date.now`, or a suite's clock. */
	readonly now?: () => number;
	/** How long a read of the manifest may take, in milliseconds: the app's, or a suite's. */
	readonly manifestTimeout?: number;
}

export class HttpSquareSource implements SquareSource {
	readonly #fetch: Fetch;
	readonly #server: string;
	readonly #now: () => number;
	readonly #manifestTimeout: number;
	#listing: SquareListing | null = null;
	#lastRead: number | null = null;
	#reading: Promise<void> | null = null;
	readonly #requests = new Map<string, Request>();
	#running = 0;
	readonly #queue: (() => void)[] = [];

	constructor({
		fetch,
		server,
		now = () => Date.now(),
		manifestTimeout = MANIFEST_TIMEOUT_MS
	}: HttpSquareSourceOptions) {
		this.#fetch = fetch;
		this.#server = server;
		this.#now = now;
		this.#manifestTimeout = manifestTimeout;
	}

	/** A decoded square can be reused only within this build. */
	archive(set: SquareSet): string | undefined {
		return this.#listing?.archives.get(set);
	}

	async square(set: SquareSet, tile: SquareTile, signal?: AbortSignal): Promise<SquareOutcome> {
		const [outcome = UNAVAILABLE] = await this.squares(set, [tile], signal);
		return outcome;
	}

	async squares(
		set: SquareSet,
		tiles: readonly SquareTile[],
		signal?: AbortSignal
	): Promise<SquareOutcome[]> {
		const none = () => tiles.map(() => UNAVAILABLE);
		const interval = this.#listing === null ? RETIRED_READ_INTERVAL_MS : READ_INTERVAL_MS;
		const asked = await untilAborted(this.#currentListing(interval), signal);
		if (asked === null) return none();
		const found = unretired(await this.#answers(asked, set, tiles, signal));
		if (found !== null) return found;
		const reread = this.#currentListing(RETIRED_READ_INTERVAL_MS, 'no-cache');
		const next = await untilAborted(reread, signal);
		if (next === null || next.archives.get(set) === asked.archives.get(set)) return none();
		return unretired(await this.#answers(next, set, tiles, signal)) ?? none();
	}

	/** What the server says of each of `tiles`, in the archive `listing` names. */
	#answers(
		listing: SquareListing,
		set: SquareSet,
		tiles: readonly SquareTile[],
		signal: AbortSignal | undefined
	): Promise<Answer[]> {
		return Promise.all(
			tiles.map((tile) => {
				const path = squarePath(listing, set, tile);
				return path === null ? Promise.resolve(UNAVAILABLE) : this.#ask(path, signal);
			})
		);
	}

	/** The manifest held once `#readListing` is done with it. */
	async #currentListing(interval: number, cache?: RequestCache): Promise<SquareListing | null> {
		await this.#readListing(interval, cache);
		return this.#listing;
	}

	/** Reads the manifest unless it was read within `interval`, or waits on the read under way. */
	#readListing(interval: number, cache?: RequestCache): Promise<void> {
		if (this.#reading !== null) return this.#reading;
		const now = this.#now();
		const last = this.#lastRead;
		if (last !== null && now >= last && now - last < interval) return Promise.resolve();
		this.#lastRead = now;
		const reading = this.#fetchListing(cache).finally(() => {
			this.#reading = null;
		});
		this.#reading = reading;
		return reading;
	}

	async #fetchListing(cache: RequestCache | undefined): Promise<void> {
		let manifest: unknown;
		try {
			const signal = AbortSignal.timeout(this.#manifestTimeout);
			const response = await this.#fetch(
				`${this.#server}/manifest.json`,
				cache === undefined ? { signal } : { cache, signal }
			);
			if (response.status !== OK) return;
			manifest = await response.json();
		} catch {
			return;
		}
		const read = squareListingIn(manifest);
		const held = this.#listing;
		if (read !== null && (held === null || read.revision >= held.revision)) this.#listing = read;
	}

	/** The server's answer for `path`, shared with every reader asking for it meanwhile. */
	async #ask(path: string, signal: AbortSignal | undefined): Promise<Answer> {
		if (signal?.aborted === true) return UNAVAILABLE;
		const url = `${this.#server}/${path}`;
		const request = this.#requests.get(url) ?? this.#start(url);
		request.waiting += 1;
		const answer = await untilAborted(request.answer, signal);
		if (answer !== null) return answer;
		// Given up on: the request goes on while another reader waits on it.
		request.waiting -= 1;
		if (request.waiting === 0 && this.#requests.get(url) === request) {
			this.#requests.delete(url);
			request.controller.abort();
		}
		return UNAVAILABLE;
	}

	#start(url: string): Request {
		const controller = new AbortController();
		const answer = this.#request(url, controller.signal).finally(() => {
			if (this.#requests.get(url) === request) this.#requests.delete(url);
		});
		const request: Request = { answer, controller, waiting: 0 };
		this.#requests.set(url, request);
		return request;
	}

	async #request(url: string, signal: AbortSignal): Promise<Answer> {
		await this.#turn();
		try {
			if (signal.aborted) return UNAVAILABLE;
			const response = await this.#fetch(url, { signal });
			if (response.status === GONE) return { status: 'retired' };
			if (response.status === NO_CONTENT) return ABSENT;
			if (response.status !== OK) return UNAVAILABLE;
			const file = new Uint8Array(await response.arrayBuffer());
			return file.length === 0 ? ABSENT : { status: 'found', file };
		} catch {
			return UNAVAILABLE;
		} finally {
			this.#leave();
		}
	}

	/** Returns once fewer than `CONCURRENT_REQUESTS` are out, counting this one. */
	#turn(): Promise<void> {
		if (this.#running < CONCURRENT_REQUESTS) {
			this.#running += 1;
			return Promise.resolve();
		}
		return new Promise((resolve) => this.#queue.push(resolve));
	}

	/** Hands the place of a request that is done to the next in line. */
	#leave(): void {
		const next = this.#queue.shift();
		if (next === undefined) this.#running -= 1;
		else next();
	}
}

/** `answers` as outcomes, or `null` when the archive one was asked of is retired. */
function unretired(answers: readonly Answer[]): SquareOutcome[] | null {
	const outcomes: SquareOutcome[] = [];
	for (const answer of answers) {
		if (answer.status === 'retired') return null;
		outcomes.push(answer);
	}
	return outcomes;
}

/** `promise`'s value, or `null` as soon as `signal` aborts, or at once if it has. */
function untilAborted<Value>(promise: Promise<Value>, signal?: AbortSignal): Promise<Value | null> {
	if (signal === undefined) return promise;
	if (signal.aborted) return Promise.resolve(null);
	return new Promise((resolve) => {
		const abandon = () => {
			resolve(null);
		};
		signal.addEventListener('abort', abandon, { once: true });
		void promise.then((value) => {
			signal.removeEventListener('abort', abandon);
			resolve(value);
		});
	});
}
