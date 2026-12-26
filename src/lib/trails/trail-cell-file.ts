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

export async function readTrailCell(file: Uint8Array, inflate: Inflate): Promise<Read> {
	try {
		const reader = new PackedReader(await unpackedBody(file, 'OHTC', 1, inflate));
		const scale = readScale(reader);
		const strings = reader.readStrings();
		const position = { latitude: 0, longitude: 0 };
		const relations: TrailRelation[] = [];
		let id = 0;
		for (let remaining = reader.readCount(); remaining > 0; remaining -= 1) {
			id = stepped(id, reader.readStep());
			const tags = new Map<string, string>();
			for (let tagsLeft = reader.readCount(); tagsLeft > 0; tagsLeft -= 1)
				tags.set(reader.readIndexedString(strings), reader.readIndexedString(strings));
			const ways: Way[] = [];
			for (let waysLeft = reader.readCount(); waysLeft > 0; waysLeft -= 1) {
				const role = reader.readIndexedString(strings);
				const points: Coordinate[] = [];
				for (let pointsLeft = reader.readCount(); pointsLeft > 0; pointsLeft -= 1) {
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
