// TrailCellFile.swift. OHTC stores relations as member ways. A position
// steps from the last point written, even across a relation boundary.

import type { Coordinate } from '#lib/general/geodesy.ts';
import {
	PackedFileError,
	PackedReader,
	readPosition,
	readScale,
	stepped,
	unpackedBody,
	type Inflate,
	type PackedProblem
} from '#lib/tiles/packed-bytes.ts';

// Even a zero step takes a full Coordinate in memory. Bound the inflated
// bytes and the objects separately, before allocating either. Across the
// 11,309 cells in trails-20261225-20 the maxima were 501,983 bytes, 2,353
// strings, 1,633 relations, 16,010 tags, 13,688 ways and 152,097 points.
// Leave at least twice that room for future builds.
const MAXIMUM_BYTES = 1_048_576;
const MAXIMUM_STRINGS = 8192;
const MAXIMUM_RELATIONS = 4096;
const MAXIMUM_TAGS = 32768;
const MAXIMUM_WAYS = 32768;
const MAXIMUM_POINTS = 327680;
// Build.swift drops a relation with 500 or more members before filing it.
const MAXIMUM_WAYS_PER_RELATION = 499;

function count(reader: PackedReader, remaining: number): number {
	const size = reader.readCount();
	if (size > remaining) throw new PackedFileError('corrupt');
	return size;
}

interface Way {
	readonly role: string;
	readonly points: readonly Coordinate[];
}

export interface TrailRelation {
	readonly id: number;
	readonly tags: ReadonlyMap<string, string>;
	readonly ways: readonly Way[];
}

type Read =
	| { readonly ok: true; readonly relations: readonly TrailRelation[] }
	| { readonly ok: false; readonly problem: PackedProblem };

export type Pause = () => Promise<void> | undefined;
export async function readTrailCell(
	file: Uint8Array,
	inflate: Inflate,
	pause?: Pause
): Promise<Read> {
	try {
		const reader = new PackedReader(await unpackedBody(file, 'OHTC', 1, inflate, MAXIMUM_BYTES));
		const scale = readScale(reader);
		const strings = reader.readStrings(MAXIMUM_STRINGS);
		const position = { latitude: 0, longitude: 0 };
		const relations: TrailRelation[] = [];
		let id = 0;
		let tagsRemaining = MAXIMUM_TAGS;
		let waysRemaining = MAXIMUM_WAYS;
		let pointsRemaining = MAXIMUM_POINTS;
		for (let remaining = count(reader, MAXIMUM_RELATIONS); remaining > 0; remaining -= 1) {
			const turn = pause?.();
			if (turn) await turn;
			id = stepped(id, reader.readStep());
			const tags = new Map<string, string>();
			const tagCount = count(reader, tagsRemaining);
			tagsRemaining -= tagCount;
			for (let tagsLeft = tagCount; tagsLeft > 0; tagsLeft -= 1)
				tags.set(reader.readIndexedString(strings), reader.readIndexedString(strings));
			const ways: Way[] = [];
			const wayCount = count(reader, Math.min(waysRemaining, MAXIMUM_WAYS_PER_RELATION));
			waysRemaining -= wayCount;
			for (let waysLeft = wayCount; waysLeft > 0; waysLeft -= 1) {
				const role = reader.readIndexedString(strings);
				const points: Coordinate[] = [];
				const pointCount = count(reader, pointsRemaining);
				pointsRemaining -= pointCount;
				for (let pointsLeft = pointCount; pointsLeft > 0; pointsLeft -= 1) {
					readPosition(reader, position, scale);
					points.push({
						latitude: position.latitude / scale,
						longitude: position.longitude / scale
					});
				}
				ways.push({ role, points });
			}
			relations.push({ id, tags, ways });
		}
		if (!reader.isAtEnd) throw new PackedFileError('corrupt');
		return { ok: true, relations };
	} catch (error) {
		if (!(error instanceof PackedFileError)) throw error;
		return { ok: false, problem: error.problem };
	}
}
