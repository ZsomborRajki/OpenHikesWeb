import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { changed, merge, type Revision } from './vectors.ts';

function read(name: string) {
	const bytes = readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url));
	return JSON.parse(gunzipSync(bytes, { maxOutputLength: 4096 }).toString()) as Revision;
}

const names = [
	'added',
	'clear',
	'cold',
	'collision',
	'combined',
	'compacted',
	'delete',
	'different',
	'direct',
	'dropCold',
	'dropFountain',
	'equal',
	'fewer',
	'finalDelete',
	'fountain',
	'initial',
	'joined',
	'keepCold',
	'keepFountain',
	'keepSame',
	'more',
	'name',
	'otherName',
	'places',
	'recorded',
	'recording',
	'renamed',
	'reordered',
	'resumed',
	'retained',
	'revealed',
	'ridge',
	'same',
	'sameField',
	'saved',
	'sorted',
	'spring',
	'staged',
	'style',
	'survivor',
	'tombstone',
	'trimmed',
	'walked'
] as const;
export const golden = Object.fromEntries(names.map((name) => [name, read(name)])) as Record<
	(typeof names)[number],
	Revision
>;

function replayPlaces(initial: Revision) {
	const saved = changed(initial, golden.saved.hike, 'phone');
	const fewer = changed(saved, golden.fewer.hike, 'phone');
	const added = changed(saved, golden.added.hike, 'web');
	const places = merge(fewer, added);
	const resumed = changed(places, golden.resumed.hike, 'web');
	const more = changed(saved, golden.more.hike, 'third');
	const reordered = changed(resumed, golden.reordered.hike, 'web');
	const spring = changed(initial, golden.spring.hike, 'base');
	const cold = changed(spring, golden.cold.hike, 'a');
	const same = changed(spring, golden.same.hike, 'b');
	const fountain = changed(spring, golden.fountain.hike, 'c');
	const dropCold = changed(cold, initial.hike, 'a');
	const dropFountain = changed(fountain, initial.hike, 'c');
	const equal = merge(cold, same);
	const different = merge(cold, fountain);
	const combined = merge(equal, fountain);
	return {
		saved,
		fewer,
		added,
		places,
		resumed,
		spring,
		cold,
		same,
		fountain,
		dropCold,
		dropFountain,
		equal,
		different,
		combined,
		revealed: merge(combined, dropFountain),
		more,
		reordered,
		sorted: merge(reordered, more),
		keepSame: merge(equal, dropCold),
		keepCold: merge(different, dropFountain),
		keepFountain: merge(different, dropCold),
		clear: changed(different, initial.hike, 'phone'),
		renamed: changed(different, golden.renamed.hike, 'web')
	};
}

function replayDeletion(spring: Revision, name: Revision) {
	const tombstone = changed(spring, null, 'base');
	const ridge = changed(spring, golden.ridge.hike, 'alternate');
	const compacted = merge(tombstone, name);
	return {
		tombstone,
		ridge,
		retained: merge(tombstone, ridge),
		compacted,
		direct: merge(tombstone, name, ridge),
		staged: merge(compacted, ridge)
	};
}

export function replay() {
	const initial = changed(null, golden.initial.hike, 'phone');
	const name = changed(initial, golden.name.hike, 'phone');
	const style = changed(initial, golden.style.hike, 'web');
	const otherName = changed(initial, golden.otherName.hike, 'web');
	const removed = changed(initial, null, 'laptop');
	const collision = changed(initial, golden.collision.hike, 'other');
	const survivor = merge(removed, name, initial);
	const places = replayPlaces(initial);
	const recording = changed(initial, golden.recording.hike, 'phone');
	const trimmed = changed(recording, golden.trimmed.hike, 'phone');
	const walked = changed(recording, golden.walked.hike, 'web');
	return {
		initial,
		name,
		style,
		otherName,
		delete: removed,
		collision,
		joined: merge(name, style, initial),
		survivor,
		sameField: merge(otherName, name),
		finalDelete: changed(survivor, null, 'web'),
		...places,
		...replayDeletion(places.spring, name),
		recording,
		trimmed,
		walked,
		recorded: merge(trimmed, walked)
	};
}
