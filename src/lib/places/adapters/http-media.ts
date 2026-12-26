import { Revisions } from './revisions.ts';
import { photoCenter } from '#lib/general/photo-square.ts';
import {
	checkedPhotos,
	checkedPlace,
	imagePath,
	type Candidate,
	type Media,
	type Summary
} from '../photos/media.ts';

type Send = (path: string, options: RequestInit) => Promise<Response>;
type Answer = Candidate[] | Summary | Blob | 'changed';
interface Job {
	request: AbortController;
	readers: Set<AbortSignal>;
	answer: Promise<Answer>;
}

// All cards and galleries on the page share a limit, even across navigation.
// Keep successful descriptions briefly in memory, never the pictures.
export class HttpMedia implements Media {
	readonly #revisions = new Revisions();
	watch(path: string, remove: () => void) {
		return this.#revisions.watch(path, remove);
	}
	readonly #send: Send;
	readonly #now: () => number;
	readonly #cache = new Map<string, { until: number; answer: Candidate[] | Summary }>();
	readonly #jobs = new Map<string, Job>();
	readonly #waiting: (() => void)[] = [];
	#active = 0;
	#until = 0;

	constructor(send: Send, now: () => number) {
		this.#send = send;
		this.#now = now;
	}
	saveData() {
		const browser = navigator as Navigator & { connection?: { saveData?: boolean } };
		return (
			browser.connection?.saveData === true ||
			window.matchMedia('(prefers-reduced-data: reduce)').matches
		);
	}
	wait() {
		return Math.max(0, this.#until - this.#now());
	}

	async photos(square: number, signal: AbortSignal) {
		if (!photoCenter(square)) throw new Error('Invalid area');
		return (await this.#read('/api/photos', signal, JSON.stringify({ square }))) as Candidate[];
	}
	async place(id: string, signal: AbortSignal) {
		if (!/^Q[1-9]\d{0,9}$/.test(id)) throw new Error('Invalid place');
		const languages = navigator.languages
			.filter((t) => /^[a-z]{2,3}(?:-[a-z0-9]{1,8}){0,3}$/i.test(t))
			.slice(0, 10);
		return (await this.#read(
			'/api/places/' + id,
			signal,
			JSON.stringify({ languages })
		)) as Summary;
	}
	async image(path: string, signal: AbortSignal) {
		if (!imagePath.test(path)) throw new Error('Invalid image');
		if (this.#revisions.changed(path)) return 'changed';
		const answer = await this.#read(path, signal);
		return this.#revisions.changed(path) ? 'changed' : (answer as Blob);
	}

	async #read(path: string, signal: AbortSignal, body?: string) {
		signal.throwIfAborted();
		const key = path + (body ?? '');
		const cached = this.#cache.get(key);
		if (cached && cached.until > this.#now()) return this.#revisions.filter(cached.answer);
		const job = this.#jobs.get(key) ?? this.#start(key, path, body);
		job.readers.add(signal);
		const leave = () => {
			job.readers.delete(signal);
			if (!job.readers.size && this.#jobs.get(key) === job) {
				this.#jobs.delete(key);
				job.request.abort();
			}
		};
		signal.addEventListener('abort', leave, { once: true });
		try {
			const result = await job.answer;
			signal.throwIfAborted();
			return result;
		} finally {
			signal.removeEventListener('abort', leave);
			leave();
		}
	}

	#start(key: string, path: string, body?: string) {
		const request = new AbortController();
		const answer = this.#run(key, path, request.signal, body).finally(() => {
			if (this.#jobs.get(key)?.request === request) this.#jobs.delete(key);
			const next = this.#waiting.shift();
			if (next) next();
			else this.#active--;
		});
		const job = { request, answer, readers: new Set<AbortSignal>() };
		this.#jobs.set(key, job);
		return job;
	}

	async #run(key: string, path: string, signal: AbortSignal, body?: string) {
		if (this.#active >= 2) await this.#queued(path);
		else this.#active++;
		signal.throwIfAborted();
		if (!body && this.#revisions.changed(path)) return 'changed';
		if (this.wait() || (!path.startsWith('/api/places/') && this.saveData()))
			throw new Error('Unavailable');
		const response = await this.#send(path, {
			...(body
				? { method: 'POST', headers: { 'content-type': 'application/json' }, body }
				: { method: 'GET' }),
			signal: AbortSignal.any([signal, AbortSignal.timeout(48000)]),
			cache: 'no-store',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			redirect: 'error'
		});
		if (response.status !== 200) return this.#failure(response, path, body);
		if (!body) return jpeg(response);
		return this.#metadata(response, path, key);
	}
	#queued(path: string) {
		return new Promise<void>((resolve) => {
			if (priority(path)) this.#waiting.unshift(resolve);
			else this.#waiting.push(resolve);
		});
	}
	async #metadata(response: Response, path: string, key: string) {
		const value: unknown = await response.json();
		const answer =
			path === '/api/photos'
				? checkedPhotos(value as { photos: Candidate[] })
				: checkedPlace(value as Summary);
		if (!Array.isArray(answer) && answer.photoIncomplete) {
			this.#pause(answer.retryAfterSeconds);
		} else {
			if (this.#cache.size >= 64) this.#cache.delete(this.#cache.keys().next().value ?? '');
			const until = this.#now() + 300000;
			this.#cache.set(key, { answer: this.#revisions.filter(answer), until });
			setTimeout(() => {
				if (this.#cache.get(key)?.until === until) this.#cache.delete(key);
			}, 300000);
		}
		return this.#revisions.filter(answer);
	}
	#failure(response: Response, path: string, body?: string): 'changed' {
		if (!body && response.status === 409) {
			this.#revisions.reject(path);
			for (const entry of this.#cache.values()) entry.answer = this.#revisions.filter(entry.answer);
			return 'changed';
		}
		if (response.status === 429 || response.status === 503) {
			const raw = response.headers.get('retry-after') ?? '';
			this.#pause(
				/^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw) - this.#now()) / 1000)
			);
		}
		throw new Error('Unavailable');
	}
	#pause(seconds = 30) {
		const now = this.#now();
		this.#until = Math.max(
			this.#until,
			now + (Number.isSafeInteger(now + seconds * 1000) && seconds >= 0 ? seconds : 30) * 1000
		);
	}
}

async function jpeg(response: Response) {
	const file = await response.blob();
	if (file.type !== 'image/jpeg' || !file.size || file.size > 4 * 1024 * 1024)
		throw new Error('Invalid JPEG');
	return file;
}

function priority(path: string) {
	return path.endsWith('/960') || path.startsWith('/api/places/');
}
