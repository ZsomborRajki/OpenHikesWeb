# Check Safari retention on a real iPhone

Use only synthetic data and private test origins. Neither a browser profile
in Playwright nor changing the clock measures seven days of Safari use.
Treat retention as an observation specific to the device and build.
Compare [WebKit’s tracking prevention](https://webkit.org/tracking-prevention/)
and [storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/).

1. Record iOS and Safari versions, free space and tracking prevention
   settings. On a private test network, use trusted HTTPS in front of a
   local Vite development server. Use fresh, independent test sites with
   different registrable domains. Keep their origins stable. Load an empty
   test page on each origin with Safari Web Inspector attached. Never expose
   the development server publicly or use an OpenHikes production origin.
2. Run the snippet below in the inspector on each site. Record the result
   of the actual first persistence request and the later persisted state.
   Keep separate cases for granted and denied in ordinary Safari, an
   ordinary Safari site used daily, and a Home Screen web app launched
   standalone and seeded independently. Record unavailable cases as such
   if Safari gives no choice. A standalone grant cannot stand in for
   an ordinary tab grant.
3. Close and reopen each context and verify the saved hike with the read
   snippet. Record the last interaction date. Close the contexts. Use Safari
   daily on unrelated sites for at least eight distinct days. Visit only
   the daily control among the test sites. Log usage days, any restarts,
   changes to free space and any deliberate data clearing. Avoid changes
   to settings, simulated dates or pressure on storage.
4. Reopen each original context and use only the read snippet. Record
   whether the exact ID, timestamps and both points survive, together with
   the persisted state. Distinguish unreadable data from a missing record.
   Check the daily control. Repeat on another device before drawing any
   conclusion. Clearing test site data at the end should remove the copy.
   A surviving example gives no guarantee against eviction.

## First save

Run on a blank page served by the private development server so no map
or external service is involved. Keep this page outside the production build.

```js
const { IndexedDBHikeLibrary } =
	await import('/src/lib/library/adapters/indexed-db-hike-library.ts');
const store = new IndexedDBHikeLibrary(undefined, async () => {
	const result = await navigator.storage.persist();
	console.log('persist', result);
	return result;
});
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
);
await navigator.storage.persisted();
```

## Read after reopening

```js
const { IndexedDBHikeLibrary } =
	await import('/src/lib/library/adapters/indexed-db-hike-library.ts');
await new IndexedDBHikeLibrary().load('check');
await navigator.storage.persisted();
```
