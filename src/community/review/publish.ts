import { boundedTitle } from '#lib/general/bounded-text.ts';
import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { Problem } from '../intake/parts.ts';
import { rows } from '../mirror/catalog.ts';
import { check } from '../mirror/checks.ts';
import { create, prefix } from '../mirror/files.ts';
import { recover, type Claim, type Review } from './decisions.ts';
import { line, type Upload } from './upload.ts';

interface Selection {
	title: string | null;
	slots: number[];
	draft: Upload;
}

function demand(value: boolean): asserts value {
	if (!value) throw new Problem(400);
}

export async function selection(draft: Upload, form: URLSearchParams): Promise<Selection> {
	const slots = form.getAll('photo').map((raw) => {
		const slot = Number(raw);
		demand(
			String(slot) === raw && Number.isInteger(slot) && slot >= 0 && slot < draft.photos.length
		);
		return slot;
	});
	demand(new Set(slots).size === slots.length);
	const title = form.get('title');
	if (draft.item.kind === 'hike')
		demand(title !== null && title === boundedTitle(title) && !title.includes('\0'));
	else demand(title === null && slots.length > 0);
	const parsed = await line(draft);
	if (parsed) demand(parseShareDocument(JSON.stringify({ ...parsed.document, title })).ok);
	// An unavailable image is never a reviewer's choice to omit it.
	for (const slot of draft.photos.keys()) {
		try {
			await draft.read(slot);
		} catch {
			throw new Problem(424);
		}
	}
	return { title, slots: slots.sort((a, b) => a - b), draft };
}

async function details(env: Review, choice: Selection, started: number, generation: string) {
	const { draft, title } = choice;
	const { day, listing } = draft.item;
	const parsed = await line(draft);
	if (!parsed) {
		check(listing !== null);
		const relation = listing.startsWith('osm:r/');
		return {
			hike_id: relation ? null : listing,
			osm_relation: relation ? Number(listing.slice(6)) : null,
			taken_on: day
		};
	}
	const text = JSON.stringify({ ...parsed.document, title });
	demand(parseShareDocument(text).ok);
	const start = parsed.hike.route[0];
	check(start !== undefined && parsed.hike.figures.distanceMeters !== null);
	const route = await create(
		env,
		generation,
		'route.json',
		new TextEncoder().encode(text),
		started
	);
	return {
		title,
		hike_date: day,
		distance_meters: parsed.hike.figures.distanceMeters,
		latitude: start.latitude,
		longitude: start.longitude,
		route_key: route.key
	};
}

async function pictures(env: Review, choice: Selection, started: number, generation: string) {
	const photos = [];
	for (const [index, slot] of choice.slots.entries()) {
		const bytes = await choice.draft.read(slot);
		const render = async (width: 320 | 1280 | 1600) => {
			const image = await env.images.jpeg(bytes, width);
			check(image[0] === 255 && image[1] === 216 && image.at(-2) === 255 && image.at(-1) === 217);
			return create(env, generation, String(index) + '-' + String(width) + '.jpg', image, started);
		};
		photos.push({
			coordinate: choice.draft.photos[slot]?.coordinate,
			original: await render(1600),
			small: await render(320),
			large: await render(1280)
		});
	}
	return JSON.stringify(photos);
}

async function reserve(env: Review, { id, actor, started }: Claim) {
	const generation = env.generation();
	prefix(generation);
	const [row] = await rows(
		env.db,
		`INSERT INTO mirror_stage(generation,started,nonce,web_id,reviewer)
 SELECT ?,?,?,?,? WHERE ?+300>unixepoch()
 AND NOT EXISTS(SELECT 1 FROM generations WHERE generation=?)
 AND NOT EXISTS(SELECT 1 FROM web_events WHERE submission_id=?) RETURNING generation`,
		generation,
		started,
		env.ownerNonce(),
		id,
		actor,
		started,
		generation,
		id
	);
	check(row !== undefined);
	return generation;
}

export async function publish(env: Review, owner: Claim, choice: Selection) {
	const { started, id } = owner;
	const { item } = choice.draft;
	check(id === item.id);
	const generation = await reserve(env, owner);
	const record = {
		id: 'web-' + generation,
		source: 'web',
		submission_id: id,
		generation,
		author_id: item.author_id,
		author_name: item.author_name,
		...(await details(env, choice, started, generation)),
		photos: await pictures(env, choice, started, generation)
	};
	const table = item.kind === 'hike' ? 'hikes' : 'contributions';
	const parent = item.listing !== null && !item.listing.startsWith('osm:r/') ? [item.listing] : [];
	// Manifest, allocation and decision all land in this single statement.
	const keys = Object.keys(record);
	const [row] = await rows<{ id: string }>(
		env.db,
		`INSERT INTO ${table}(${keys.join(',')},published_at)
 SELECT ${keys.map(() => '?').join(',')},unixepoch() FROM mirror_stage
 WHERE generation=? AND started=? AND web_id=? AND conflict=0 AND in_flight=0
 AND started+300>unixepoch() AND NOT EXISTS(SELECT 1 FROM web_events WHERE submission_id=?)
 ${parent.length ? 'AND EXISTS(SELECT 1 FROM hikes WHERE id=? AND (verified_until IS NULL OR verified_until>unixepoch()))' : ''}
 RETURNING id`,
		...Object.values(record),
		generation,
		started,
		id,
		id,
		...parent
	);
	if (row?.id !== record.id) throw new Problem(409);
	await recover(env);
}
