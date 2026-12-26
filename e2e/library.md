# Check Safari retention on a real iPhone

Use only synthetic data and private test origins. Neither a browser profile
in Playwright nor changing the clock measures seven days of Safari use.
Treat retention as an observation specific to the device and build.
Compare [WebKit’s tracking prevention](https://webkit.org/tracking-prevention/)
and [storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/).

1. Record iOS and Safari versions, free space and tracking prevention
   settings. On a private test network, use trusted HTTPS in front of a
   local Vite development server. Use fresh, independent test sites with
   different registrable domains. Keep their origins stable. Have the reverse proxy serve
   the private page below at `/` and forward module requests to Vite,
   rewriting upstream Host to localhost or allowing each specific test host
   in Vite. Use the same HTTPS origin for modules and page. Never expose
   the development server publicly or use an OpenHikes production origin.
2. On each separate site attach Safari Web Inspector. Wait for Save to
   become enabled and tap it on the phone once. Record the time of this
   interaction and confirm a successful save. Record the result
   of the actual first persistence request and the later persisted state.
   Keep separate cases for granted and denied in ordinary Safari, an
   ordinary Safari site used daily, and a Home Screen web app launched
   standalone and seeded independently. Record unavailable cases as such
   if Safari gives no choice. A standalone grant cannot stand in for
   an ordinary tab grant.
3. Close and reopen each context and verify the saved hike with the read
   snippet. Record the last interaction date. Close the contexts. Use Safari
   daily on unrelated sites for at least eight distinct days. Each day open only
   the daily control among the test sites, tap its Daily check button on
   the phone and record the time and result. Log usage days, any restarts,
   changes to free space and any deliberate data clearing. Avoid changes
   to settings, simulated dates or pressure on storage.
4. Reopen each original context and use only the read snippet. Record
   whether the exact ID, timestamps and both points survive, together with
   the persisted state. Distinguish unreadable data from a missing record.
   Check the daily control. Repeat on another device before drawing any
   conclusion. Clearing test site data at the end should remove the copy.
   A surviving example gives no guarantee against eviction.

## First save

Serve this HTML only from the private proxy. Keep it outside the production
build. Install the standalone case before seeding it and tap Save in the
standalone window only.

```html
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<button id="save" disabled>Save</button>
<button id="daily">Daily check</button>
<pre></pre>
<script type="module">
	import { IndexedDBHikeLibrary } from '/src/lib/library/adapters/indexed-db-hike-library.ts';
	const show = (result) => {
		document.querySelector('pre').textContent = JSON.stringify(result);
	};
	const store = new IndexedDBHikeLibrary(undefined, async () => {
		const result = await navigator.storage.persist();
		console.log('persist', result);
		return result;
	});
	document.querySelector('#daily').onclick = async () => show(await store.load('check'));
	const save = document.querySelector('#save');
	save.disabled = false;
	save.onclick = async () => {
		save.disabled = true;
		show(
			await store.save(
				{
					id: 'check',
					title: 'Test',
					date: '2026-01-01',
					kind: 'walk',
					source: { kind: 'file', name: 'test.gpx', track: 0 },
					startsAt: 1767225600000,
					route: [
						{ latitude: 46, longitude: 10, seconds: 0 },
						{ latitude: 46.001, longitude: 10, seconds: 90 }
					],
					figures: {
						distanceMeters: 111,
						ascentMeters: null,
						descentMeters: null,
						highestMeters: null,
						lowestMeters: null,
						durationSeconds: 90,
						movingSeconds: 90,
						estimatedSeconds: null
					},
					recorded: false,
					sharedBy: null,
					tint: '#123456',
					places: [],
					notes: null,
					analysis: null
				},
				null
			)
		);
	};
</script>
```

## Read after reopening

```js
const { IndexedDBHikeLibrary } =
	await import('/src/lib/library/adapters/indexed-db-hike-library.ts');
console.log(await new IndexedDBHikeLibrary().load('check'));
await navigator.storage.persisted();
```

## Installed build and offline maps

The private production build needs a separate physical-device check.
Run the procedure above again with the built app on fresh private HTTPS
origins, keeping all external traffic blocked and answering tile requests
with test fixtures. Install from Safari before importing a synthetic GPX
in the standalone window. Record the observed icon, launch path, display
mode, browser versus installed storage, and persistence result for each
device. Save a map and record its size. In airplane mode, fully close
and relaunch, open the list, hike and chart, pan along the route, and
verify the vector background and hiking routes. Repeat after eight days
of Safari use with the same controls. Check that deleting a hike releases
only unshared tiles, that browser data clearing removes downloads, and
that updating the build leaves another tab’s work intact. Record failures
and storage pressure separately. These checks are pending. They give no
evidence of Google sign-in or cross-device recovery. The independent
[two-client Drive test](../scripts/drive/README.md) is still required.
