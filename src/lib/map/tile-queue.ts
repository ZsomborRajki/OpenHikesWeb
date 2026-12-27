import type { TileRequest, TileResult } from './tile-messages.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';

type Job = TileRequest & { tile: SquareTile };
type Render = (job: Job, signal: AbortSignal) => Promise<TileResult>;

// A map can request many more tiles than it can draw at once. Keep
// at most four sets of decoded squares, grids and canvases in flight.
export function tileQueue(
	render: Render,
	reply: (id: number, result: TileResult) => void,
	currentArchive: () => string | undefined
) {
	let revision = 0;
	let held: string | undefined;
	// Image creation can outlive the archive used to sample its grid.
	// Stamp results immediately before transfer, in worker delivery order.
	function finish(id: number, result: TileResult) {
		const archive = currentArchive();
		if (!archive) {
			reply(id, result);
			return;
		}
		if (archive !== held) {
			held = archive;
			revision++;
		}
		if (result.archive && result.archive !== archive) {
			release(result);
			reply(id, { partial: true, archive, revision, retired: true });
		} else reply(id, { ...result, archive, revision });
	}
	const queued = new Map<number, Job>();
	const active = new Map<number, AbortController>();
	async function run(job: Job, controller: AbortController) {
		const { id } = job;
		try {
			const result = await render(job, controller.signal);
			if (!controller.signal.aborted) finish(id, result);
			else release(result);
		} catch {
			if (!controller.signal.aborted) reply(id, { partial: true });
		} finally {
			active.delete(id);
			drain();
		}
	}
	function drain() {
		for (const [id, job] of queued) {
			if (active.size >= 4) break;
			queued.delete(id);
			const controller = new AbortController();
			active.set(id, controller);
			void run(job, controller);
		}
	}
	return (request: TileRequest) => {
		const { tile, id } = request;
		if (!tile) {
			queued.delete(id);
			active.get(id)?.abort();
			return;
		}
		queued.set(id, { ...request, tile });
		drain();
	};
}

function release(result: TileResult) {
	if (result.data && !(result.data instanceof ArrayBuffer)) result.data.close();
}
