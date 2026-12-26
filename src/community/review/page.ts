import { formatDateTime } from '#lib/general/formatting.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import { rows } from '../mirror/catalog.ts';
import type { Review } from './decisions.ts';
import { line, type Upload } from './upload.ts';
import { location, plot, map } from './plot.ts';

function text(raw: string) {
	return raw
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

export function page(title: string, body: string, status = 200) {
	return new Response(
		`<!doctype html><html lang="en"><head><meta charset="utf-8">
 <title>${title} · OpenHikes review</title>
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/review.css">
 <script src="/history.js" defer></script></head>
 <body><main><nav><a href="/">Review queue</a> · <a href="/published">Published</a></nav>
 <p>OpenHikes · Local rehearsal</p><h1>${title}</h1>${body}</main></body></html>`,
		{ status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
	);
}

function date(seconds: number) {
	return formatDateTime(new Date(seconds * 1000), 'en-US', 'UTC') + ' UTC';
}

interface Summary {
	id: string;
	name: string;
	author_name: string;
	stamp: number;
	count: number;
}
function caption(row: Summary) {
	return `<bdi>${text(row.name)}</bdi> · <bdi>${text(row.author_name)}</bdi> · Photos ${String(row.count)} · ${date(row.stamp)}`;
}

// Read names only after checking notice IDs. A review might close while
// WAITING is answering, so apply the same filter to the result too.
async function available<T extends { id: string }>(env: Review, items: T[]) {
	const closed = await rows<{ submission_id: string }>(
		env.db,
		'SELECT submission_id FROM web_events WHERE submission_id IN (SELECT value FROM json_each(?))',
		JSON.stringify(items.map((i) => i.id))
	);
	const ids = new Set(closed.map((i) => i.submission_id));
	return items.filter((i) => !ids.has(i.id));
}
export async function queue(env: Review) {
	const notices = await rows<{ id: string }>(
		env.waiting.db,
		'SELECT submission_id AS id FROM notices'
	);
	const open = await available(env, notices);
	const items = await rows<Summary>(
		env.waiting.db,
		`SELECT id,coalesce(title,'Photos for '||listing) AS name,
 author_name,queued_at AS stamp,json_array_length(photos) AS count FROM notices JOIN submissions ON submission_id=id
 WHERE id IN (SELECT value FROM json_each(?)) ORDER BY queued_at,id`,
		JSON.stringify(open.map((i) => i.id))
	);
	const waiting = await available(env, items);
	return page(
		'Waiting for review',
		waiting.length
			? `<ol>${waiting.map((row) => `<li><a href="/review/${text(row.id)}">${caption(row)}</a></li>`).join('')}</ol>`
			: '<p>No uploads are waiting. Refresh the queue to check again.</p>'
	);
}

export async function published(env: Review) {
	const items = await rows<Summary>(
		env.db,
		`SELECT id,title AS name,author_name,published_at AS stamp,photo_count AS count FROM hikes WHERE source='web'
 UNION ALL SELECT id,'Photos for '||coalesce(hike_id,'osm:r/'||osm_relation),author_name,published_at,photo_count FROM contributions WHERE source='web'
 ORDER BY stamp DESC,id`
	);
	return page(
		'Published on the web',
		items.length
			? items
					.map(
						(row) => `<section><h2>${caption(row)}</h2>
 <p>${text(row.id)}</p><details><summary>Take down</summary>
 <p>This also removes any photo contributions to this hike.</p>
 <form method="post" action="/remove/${text(row.id)}"><button name="confirm" value="remove">Confirm takedown</button></form></details></section>`
					)
					.join('')
			: '<p>No web publications. Check the review queue for uploads.</p>'
	);
}

function route(hike: SharedHike, draft: Upload) {
	const places = hike.places
		.map(
			(p, i) =>
				`<li>P${String(i + 1)} · ${text(p.name)} · ${text(p.kind)} · ${location(p)}<p>${text(p.note ?? '')}</p></li>`
		)
		.join('');
	return `${plot(hike, draft.photos)}<h2>Notes</h2><p>${text(hike.notes ?? 'None')}</p>
 <h2>Places</h2>${places ? '<ul>' + places + '</ul>' : '<p>None</p>'}`;
}

function pictures(draft: Upload) {
	return draft.photos
		.map(({ coordinate }, i) => {
			const slot = String(i);
			const number = String(i + 1);
			const src = `/photo/${text(draft.item.id)}/${slot}/${draft.proof}`;
			return `<section><a target="_blank" rel="noopener" href="${src}"><img src="${src}" alt="Open photo ${number} at full size in a new tab"></a>
 <label><input type="checkbox" name="photo" value="${slot}"> Include photo ${number}</label>
 <p>${coordinate ? 'F' + number + ' · ' + location(coordinate) : 'No pin'}</p></section>`;
		})
		.join('');
}

async function contribution(env: Review, draft: Upload) {
	const id = String(draft.item.listing);
	const [parent] = await rows<{ title: string; latitude: number; longitude: number }>(
		env.db,
		'SELECT title,latitude,longitude FROM hikes WHERE id=? AND (verified_until IS NULL OR verified_until>unixepoch())',
		id
	);
	const caption = parent
		? text(parent.title) + ' · Start ' + location(parent)
		: id.startsWith('osm:r/')
			? 'OpenStreetMap relation'
			: 'Hike unavailable';
	return `<h2>For ${text(id)}</h2><p>${caption}</p>${map(null, draft.photos, parent)}`;
}
export async function reviewPage(draft: Upload, env: Review) {
	const { item, proof } = draft;
	const parsed = await line(draft);
	const action = '/review/' + text(item.id);
	const receipt = `<input type="hidden" name="proof" value="${proof}">`;
	return page(
		item.title ? 'Review hike' : 'Review photos',
		`
 <p>${text(item.author_name)} · ${text(item.day ?? 'No date')}</p>
 <div class="columns"><div>${parsed ? route(parsed.hike, draft) : await contribution(env, draft)}</div>
 <aside><h2>What to check</h2><p>Look for private addresses, unsafe directions, spam and personal details in the credit, notes and places. Check the start, finish and pins.</p>
 <p>Open each photo at full size. Exclude identifiable people without consent, license plates, offensive material and images unrelated to the hike. Decline if the route or text is unsuitable.</p></aside></div>
 <form method="post" action="${action}/publish" autocomplete="off">${receipt}
 ${item.title ? `<label>Title <input required name="title" value="${text(item.title)}"></label>` : ''}
 <h2>Photos</h2><p>${draft.photos.length ? 'Select only photos to publish.' : 'No photos'}</p>
 <div class="columns">${pictures(draft)}</div><p id="missing" role="alert" hidden>A photo couldn’t load. Reload this upload before publishing.</p><button id="publish" disabled>Publish</button></form>
 <form method="post" action="${action}/decline">${receipt}<button>Decline</button></form>`
	);
}
