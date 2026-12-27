// Read-only test origin. This receives only the published pair.
import type { Catalog } from '../mirror/catalog.ts';
import { digest } from '../intake/keys.ts';
import { readCommunity } from '../reader/reader.ts';

const shell = `<!doctype html><html lang="en"><title>Public rehearsal</title>
<main><h1>Community hikes</h1><p role="status">Loading</p></main>
<script type="module">
const status = document.querySelector('p');
const api='/api/community/v1/';
const hits=await fetch(api+'search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'ridge'})});
const {items}=await hits.json();
for(const item of items){
 const response=await fetch(api+'hikes/'+encodeURIComponent(item.id));
 if(!response.ok)continue;
 const {document:hike,photos}=await response.json();
 const title=document.createElement('h2');
 title.textContent=hike.title;
 document.querySelector('main').append(title);
 for(const set of photos.items){
 const img=new Image();
 img.alt='Approved photograph';
 img.src=api+'photos/'+set.id+'/0/320';
 document.querySelector('main').append(img);
 }
}
status.textContent=items.length?'Published':'No hikes';
</script></html>`;

export function publicDemo(
	db: Catalog,
	read: (key: string) => Promise<Uint8Array>,
	now: () => number
) {
	const cache = new Map<string, { data: Uint8Array; expires: number }>();
	const edge = {
		db,
		read,
		now,
		sign: digest,
		digest,
		limiter: { limit: () => Promise.resolve({ success: true }) },
		match: (key: string) => Promise.resolve(cache.get(key) ?? null),
		put: (key: string, data: Uint8Array, expires: number) => {
			cache.set(key, { data, expires });
			return Promise.resolve();
		},
		forget: (key: string) => {
			cache.delete(key);
			return Promise.resolve();
		}
	};
	function handle(request: Request) {
		if (new URL(request.url).pathname === '/')
			return Promise.resolve(
				new Response(shell, {
					headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }
				})
			);
		return readCommunity(edge, request);
	}
	return {
		cache,
		handle,
		purge(generation: string) {
			for (const key of cache.keys()) if (key.startsWith(generation + '/')) cache.delete(key);
			return Promise.resolve();
		}
	};
}
