import type { Catalog } from '#lib/general/catalog.ts';
import { distanceBasis, lineOfGpx, localFileName } from '#lib/editor/editable-line.ts';
import { editedFigures } from '#lib/editor/edited-figures.ts';
import {
	MAXIMUM_GPX_BYTES,
	type GpxLine,
	type GpxProblem,
	type GpxRead
} from '#lib/hikes/gpx/gpx-reader.ts';
import type { Problem, HikeLibrary } from './hike-library.ts';
import { type Candidate, fileLabels, copyKey, personalCopy } from './new-hike.ts';

export interface Refusal {
	name?: string | null;
	track?: number;
	problem: Problem | GpxProblem | 'file';
}
function trackCopy(line: GpxLine, track: number, fileName: string, t?: Catalog): Candidate {
	const name = localFileName(fileName);
	const source = lineOfGpx(line, name);
	const { title, places, trackPlaces } = fileLabels(source, t);
	return {
		trackName: line.name,
		trackPlaces,
		changed: false,
		hike: {
			title,
			notes: line.notes,
			places,
			route: line.route,
			startsAt: line.startsAt,
			source: { kind: 'file', name, track },
			kind: line.startsAt === null ? 'trail' : 'walk',
			figures: editedFigures(line.route, distanceBasis(source)),
			recorded: false,
			sharedBy: null,
			date: null,
			tint: null,
			analysis: null
		}
	};
}

export interface Imported {
	added: number;
	refused: Refusal[];
}
interface Services {
	library: HikeLibrary;
	parse: (text: string) => GpxRead;
	digest: (text: string) => Promise<string>;
	now: Date;
	tint: string;
	text?: Catalog;
	ready?: () => Promise<void>;
}

async function parseFile(
	file: File,
	parse: Services['parse']
): Promise<GpxRead | { ok: false; problem: 'file' }> {
	if (!/\.gpx$/i.test(file.name)) return { ok: false, problem: 'notGpx' };
	if (file.size > MAXIMUM_GPX_BYTES) return { ok: false, problem: 'tooLarge' };
	try {
		return parse(await file.text());
	} catch {
		return { ok: false, problem: 'file' };
	}
}

export async function importFile(
	file: File,
	services: Services,
	signal: AbortSignal
): Promise<Imported> {
	const { name } = file;
	const read = await parseFile(file, services.parse);
	if (!read.ok) return { added: 0, refused: [{ name, problem: read.problem }] };
	await services.ready?.();
	const result: Imported = {
		added: 0,
		refused: (read.skipped ?? []).map(({ track, problem }) => ({
			name,
			track,
			problem
		}))
	};
	for (const [index, line] of read.lines.entries()) {
		const track = line.trackIndex ?? index;

		try {
			const candidate = { ...trackCopy(line, track, name, services.text), drawableIndex: index };
			const id = await copyKey(candidate, services.digest, signal);
			if (signal.aborted) break;
			const saved = await services.library.save(
				personalCopy(candidate, id, services.now, services.tint),
				null
			);
			if (saved.ok) result.added++;
			else result.refused.push({ name, track, problem: saved.problem });
		} catch {
			if (signal.aborted) break;
			result.refused.push({ name, track, problem: 'unavailable' });
		}
	}
	return result;
}
