import { area, words } from '../src/worker/names.ts';
import { isRepresentable, type Coordinate } from '#lib/general/geodesy.ts';

type Tags = Readonly<Record<string, string | undefined>>;
export interface Feature extends Coordinate {
	readonly id: string;
	readonly tags: Tags;
}

const LANGUAGES = 'en cs de el es fr hr hu it ja nl pl pt pt-BR pt-PT ro ru sv tr uk'.split(' ');
const IMPORTANCE = {
	city: 45,
	town: 34,
	village: 19,
	hamlet: 6,
	peak: 22,
	pass: 18,
	hut: 20,
	lake: 17,
	valley: 14,
	range: 19,
	park: 17,
	trail: 15
};

function naturalKind(t: Tags) {
	switch (t.natural) {
		case 'volcano':
		case 'peak':
			return 'peak';
		case 'saddle':
			return 'pass';
		case 'valley':
			return 'valley';
		case 'mountain_range':
			return 'range';
		// Older lake polygons often have no water subtag. Omit known reservoirs and waterways.
		case 'water':
			if (!t.water && !t.waterway && !t.landuse && !t.man_made) return 'lake';
	}
	return t.water === 'lake' ? 'lake' : null;
}

function classify(t: Tags): keyof typeof IMPORTANCE | null {
	switch (t.place) {
		case 'city':
		case 'town':
		case 'village':
		case 'hamlet':
			return t.place;
	}
	if (t.tourism === 'alpine_hut' || t.tourism === 'wilderness_hut') return 'hut';
	if (t.mountain_pass === 'yes') return 'pass';
	if (
		t.boundary === 'protected_area' ||
		t.boundary === 'national_park' ||
		t.leisure === 'nature_reserve'
	)
		return 'park';
	return naturalKind(t);
}

function namesOf(tags: Tags) {
	const translations = LANGUAGES.map((lang) => tags['name:' + lang]);
	const names = [tags.name, ...translations, tags.int_name, tags.official_name, tags.alt_name];
	return [
		...new Set(
			names
				.flatMap((s) => s?.split(';') ?? [])
				.map((s) => s.trim())
				.filter(Boolean)
		)
	];
}

function quote(s: string) {
	return "'" + s.replaceAll("'", "''").replace(/[\p{Cc}]/gu, ' ') + "'";
}

export function entry(feature: Feature, trail: boolean) {
	const { id, tags, latitude, longitude } = feature;
	const kind = trail ? 'trail' : classify(tags);
	const names = namesOf(tags);
	const name = names[0];
	if (!kind || !name || !isRepresentable(feature)) return null;
	const population = Number(tags.population);
	const size =
		Number.isFinite(population) && population > 0
			? Math.max(0, Math.min(24, Math.round(8 * Math.log10(population) - 32)))
			: 0;
	const importance = IMPORTANCE[kind] + size + (tags.wikidata ? 6 : 0) + Math.min(18, names.length);
	// Each alias is its own document so every word must match one name.
	const aliases = new Set(names.map((n) => words(n).join(' ')).filter(Boolean));
	const values = [
		quote(area(latitude, longitude) + ' ' + area(latitude, longitude, 4)),
		quote(id),
		quote(name),
		quote(kind),
		latitude.toFixed(7),
		longitude.toFixed(7),
		String(importance)
	];
	const tuples = Array.from(
		aliases,
		(terms) => '(' + [quote(terms), quote(terms.replaceAll(' ', '_')), ...values].join(',') + ')'
	);
	return { importance, tuples };
}

type Table = 'places' | 'trails';
export function* statements(table: Table, tuples: Iterable<string>) {
	yield `CREATE VIRTUAL TABLE ${table} USING fts5(terms,whole,area,id UNINDEXED,name UNINDEXED,kind UNINDEXED,latitude UNINDEXED,longitude UNINDEXED,importance UNINDEXED,tokenize="unicode61 tokenchars '_'",detail=column,columnsize=0,prefix='1 2 3 4');\n`;
	const insert = 'INSERT INTO ' + table + ' VALUES ';
	let batch: string[] = [];
	let bytes = 0;
	for (const tuple of tuples) {
		const size = Buffer.byteLength(tuple) + 1;
		if (size > 95000) throw new Error('Name exceeds statement budget');
		if (bytes + size > 95000) {
			yield insert + batch.join(',') + ';\n';
			batch = [];
			bytes = 0;
		}
		batch.push(tuple);
		bytes += size;
	}
	if (batch.length) yield insert + batch.join(',') + ';\n';
}
