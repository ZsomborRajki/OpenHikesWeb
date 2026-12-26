import { formatDateTime } from '#lib/general/formatting.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import { rows } from '../mirror/catalog.ts';
import type { Review } from './decisions.ts';
import { line, type Upload } from './upload.ts';
import { location, plot } from './plot.ts';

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

export async function queue(env: Review) {
	const items = await rows<Summary>(
		env.waiting.db,
		`SELECT id,coalesce(title,'Photos for '||listing) AS name,
 author_name,queued_at AS stamp,json_array_length(photos) AS count FROM notices JOIN submissions ON submission_id=id
 ORDER BY queued_at,id`
	);
	return page(
		'Waiting for review',
		items.length
			? `<ol>${items.map((row) => `<li><a href="/review/${text(row.id)}">${caption(row)}</a></li>`).join('')}</ol>`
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

function route(hike: SharedHike) {
	const places = hike.places
		.map(
			(p) =>
				`<li>${text(p.name)} · ${text(p.kind)} · ${location(p)}<p>${text(p.note ?? '')}</p></li>`
		)
		.join('');
	return `${plot(hike)}<h2>Notes</h2><p>${text(hike.notes ?? 'None')}</p>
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
 <p>${coordinate ? location(coordinate) : 'No pin'}</p></section>`;
		})
		.join('');
}

export async function reviewPage(draft: Upload) {
	const { item, proof } = draft;
	const parsed = await line(draft);
	const action = '/review/' + text(item.id);
	const receipt = `<input type="hidden" name="proof" value="${proof}">`;
	return page(
		item.title ? 'Review hike' : 'Review photos',
		`
 <p>${text(item.author_name)} · ${text(item.day ?? 'No date')}</p>
 <div class="columns"><div>${parsed ? route(parsed.hike) : '<p>For ' + text(String(item.listing)) + '</p>'}</div>
 <aside><h2>What to check</h2><p>Look for private addresses, unsafe directions, spam and personal details in the credit, notes and places. Check the start, finish and pins.</p>
 <p>Open each photo at full size. Exclude identifiable people without consent, license plates, offensive material and images unrelated to the hike. Decline if the route or text is unsuitable.</p></aside></div>
 <form method="post" action="${action}/publish" autocomplete="off">${receipt}
 ${item.title ? `<label>Title <input required name="title" value="${text(item.title)}"></label>` : ''}
 <h2>Photos</h2><p>${draft.photos.length ? 'Select only photos to publish.' : 'No photos'}</p>
 <div class="columns">${pictures(draft)}</div><button>Publish</button></form>
 <form method="post" action="${action}/decline">${receipt}<button>Decline</button></form>`
	);
}
