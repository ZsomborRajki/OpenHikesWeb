// MapLibre owns scheduling and tile retention for both local sources.
// Each gets its own worker, started only on its first tile. Panning away
// cancels the request. A partial tile can be used until the next settle.
import { addProtocol, removeProtocol, type Map as MapLibreMap } from 'maplibre-gl';
import type { TileReply } from '../tile-messages.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

let serial = 0;

export class LocalTiles {
	feet = false;
	readonly protocol = 'openhikes' + String(++serial);
	readonly #start: () => Worker;
	readonly #pending = new Map<number, (reply: TileReply) => void>();
	readonly #failed = new Map<string, { z: number; x: number; y: number }>();
	#worker: Worker | undefined;
	#serial = 0;
	#archive: string | undefined;
	#enabled = false;

	constructor(start: () => Worker) {
		this.#start = start;
	}

	attach(map: MapLibreMap, source: string): void {
		addProtocol(this.protocol, async ({ url }, { signal }) => {
			const { hostname, pathname } = new URL(url);
			const [zoom = 0, x = 0, y = 0] = pathname.slice(1).split('/').map(Number);
			const reply = await this.#ask({ zoom, x, y }, hostname === 'dark', signal);
			if (!signal.aborted && this.#enabled) {
				if (reply.partial) this.#failed.set(url, { z: zoom, x, y });
				else this.#failed.delete(url);
				if (reply.archive) {
					const changed = this.#archive && this.#archive !== reply.archive;
					this.#archive = reply.archive;
					if (changed && map.getSource(source)) map.refreshTiles(source);
				}
			}
			return { data: reply.data ?? new ArrayBuffer(0) };
		});
		map.on('moveend', () => {
			if (!this.#enabled || !this.#failed.size || !map.getSource(source)) return;
			const tiles = this.#failed.size > 128 ? undefined : [...this.#failed.values()];
			this.#failed.clear();
			map.refreshTiles(source, tiles);
		});
	}

	setEnabled(enabled: boolean): void {
		this.#enabled = enabled;
		this.#failed.clear();
		if (!enabled) this.#stop();
	}

	destroy(): void {
		this.setEnabled(false);
		removeProtocol(this.protocol);
	}

	#stop(): void {
		this.#worker?.terminate();
		this.#worker = undefined;
		for (const [id, finish] of this.#pending) finish({ id, partial: true });
	}

	#ask(tile: SquareTile, dark: boolean, signal: AbortSignal): Promise<TileReply> {
		const id = ++this.#serial;
		if (!this.#enabled || signal.aborted) return Promise.resolve({ id, partial: true });
		if (!this.#worker) {
			this.#worker = this.#start();
			this.#worker.onmessage = ({ data }: MessageEvent<TileReply>) => {
				const finish = this.#pending.get(data.id);
				if (finish) finish(data);
				else if (data.data && 'close' in data.data) data.data.close();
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
			worker.postMessage({ id, tile, dark, feet: this.feet });
		});
	}
}
