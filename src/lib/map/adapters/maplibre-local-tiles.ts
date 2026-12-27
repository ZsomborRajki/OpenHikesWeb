// MapLibre owns scheduling and tile retention for both local sources.
// Each gets its own worker, started only on its first tile. Panning away
// cancels the request. A partial tile can be used until the next settle.
import { addProtocol, removeProtocol, type Map as MapLibreMap } from 'maplibre-gl';
import type { TileReply } from '../tile-messages.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

export const GROUND = 'terrain-ground';
let serial = 0;
function release({ data }: TileReply) {
	if (data && !(data instanceof ArrayBuffer)) data.close();
}

export class LocalTiles {
	#generation = 0;
	readonly protocol = 'openhikes' + String(++serial);
	readonly #start: () => Worker;
	readonly #pending = new Map<number, (reply: TileReply) => void>();
	readonly #failed = new Map<string, { source: string; z: number; x: number; y: number }>();
	#worker: Worker | undefined;
	#serial = 0;
	#archive: string | undefined;
	#revision = 0;
	#refreshing = false;
	#enabled = false;

	constructor(start: () => Worker) {
		this.#start = start;
	}

	attach(map: MapLibreMap, source: string): void {
		addProtocol(this.protocol, async ({ url }, { signal }) => {
			const generation = this.#generation;
			const { hostname, pathname, searchParams } = new URL(url);
			const [zoom = 0, x = 0, y = 0] = pathname.slice(1).split('/').map(Number);
			const reply = await this.#ask({ zoom, x, y }, hostname, searchParams.has('feet'), signal);
			const dem = hostname === 'ground';
			if (
				signal.aborted ||
				(!dem && generation !== this.#generation) ||
				!this.#enabled ||
				this.#stale(reply)
			) {
				release(reply);
				return { data: new ArrayBuffer(0) };
			}
			this.#record(url, reply.partial, dem ? GROUND : source, { zoom, x, y });
			this.#refresh(map, source, reply);
			return { data: reply.data ?? new ArrayBuffer(0) };
		});
		map.on('moveend', () => {
			if (!this.#enabled || this.#refreshing || !this.#failed.size) return;
			const full = this.#failed.size > 128;
			for (const id of this.#sources(source)) {
				if (!map.getSource(id)) continue;
				const tiles = [...this.#failed.values()]
					.filter((item) => item.source === id)
					.map(({ x, y, z }) => ({ x, y, z }));
				if (full || tiles.length) map.refreshTiles(id, full ? undefined : tiles);
			}
			// Only a full reload clears out-of-view tiles.
			if (full) this.#failed.clear();
		});
	}

	#record(url: string, partial: boolean, source: string, { zoom, x, y }: SquareTile) {
		if (!partial) this.#failed.delete(url);
		else if (this.#failed.size <= 128) this.#failed.set(url, { source, z: zoom, x, y });
	}
	#sources(source: string) {
		return source === 'relief' ? [source, GROUND] : [source];
	}
	#stale({ archive, revision }: TileReply) {
		return (
			archive !== undefined &&
			(revision === undefined ||
				revision < this.#revision ||
				(revision === this.#revision && archive !== this.#archive))
		);
	}
	#refresh(map: MapLibreMap, source: string, { archive, revision, retired }: TileReply) {
		if (!archive) return;
		const changed = retired === true || (this.#archive && this.#archive !== archive);
		this.#archive = archive;
		this.#revision = revision ?? this.#revision;
		if (!changed || this.#refreshing) return;
		// A full reload starts overlapping requests for tiles still loading.
		// Coalesce retirements until MapLibre has consumed pending replies.
		this.#refreshing = true;
		map.once('idle', () => {
			this.#refreshing = false;
			if (!this.#enabled) return;
			this.#failed.clear();
			for (const id of this.#sources(source)) if (map.getSource(id)) map.refreshTiles(id);
		});
	}
	setEnabled(enabled: boolean): void {
		this.#generation++;
		this.#enabled = enabled;
		for (const [url, { source }] of this.#failed)
			if (!enabled || source !== GROUND) this.#failed.delete(url);
		if (!enabled) this.#stop();
	}

	destroy(): void {
		this.setEnabled(false);
		removeProtocol(this.protocol);
	}

	#stop(): void {
		this.#revision = 0;
		this.#worker?.terminate();
		this.#worker = undefined;
		for (const [id, finish] of this.#pending) finish({ id, partial: true });
	}

	#ask(tile: SquareTile, host: string, feet: boolean, signal: AbortSignal): Promise<TileReply> {
		const id = ++this.#serial;
		if (!this.#enabled || signal.aborted) return Promise.resolve({ id, partial: true });
		if (!this.#worker) {
			this.#worker = this.#start();
			this.#worker.onmessage = ({ data }: MessageEvent<TileReply>) => {
				const reply = this.#pending.get(data.id);
				if (reply) reply(data);
				else release(data);
			};
			this.#worker.onerror = () => this.#stop();
		}
		const worker = this.#worker;
		return new Promise((resolve) => {
			const cancel = () => {
				worker.postMessage({ id });
				finish({ id, partial: true });
			};
			const finish = (answer: TileReply) => {
				signal.removeEventListener('abort', cancel);
				this.#pending.delete(id);
				resolve(answer);
			};
			this.#pending.set(id, finish);
			signal.addEventListener('abort', cancel, { once: true });
			worker.postMessage({
				id,
				tile,
				dark: host === 'dark',
				feet,
				...(host === 'ground' && { ground: true })
			});
		});
	}
}
