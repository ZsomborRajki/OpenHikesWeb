# AGENTS.md

How code is written in this repository: the commands, the architecture, the
conventions, and the decisions that are already settled. Read it before
changing anything. [`README.md`](README.md) says what the site is and how to
run it.

This is the web side of the [OpenHikes](https://github.com/ZsomborRajki/OpenHikes)
iOS app and its Android sibling: where hikes shared from either app open, and
where a trail can be drawn or a route edited for them. A hiker shares a hike,
the app saves it, to CloudKit from iOS and to this site's Worker from
Android, and makes a link, and anyone with the link sees the hike here, on
the OpenHikes map. Anyone can also draw a trail here, stop by stop along
OpenStreetMap's paths, or edit the route of a shared hike or of a GPX file
of their own as the app's Edit Route does, and take either to the app as a
GPX file; the site keeps none of it (see _Settled decisions_). It also
publishes the privacy policy, the terms and the support page that both the
iOS app and the Android app link to (see _The documents_). It is kept
small on purpose. Clean structure comes before more
features, and a feature that does not fit the structure waits until the
structure is ready for it.

## House rules

- **`npm run verify` passes before a change is done.** It is every gate CI
  runs.
- **Only `src/lib/app` names an adapter, and only `src/routes` knows the
  router.** See _Architecture_. `npm run lint` enforces both.
- **A suite never reaches the network.** Unit suites use stand-ins. Browser
  suites run on the sketch map, answer the page's requests for a hike and to
  the tile server themselves, and fail on a request that leaves the machine.
- **Never commit `.dev.vars`, or a token of any kind anywhere.**
- **No fixed sleeps.** Wait on the effect, never on a duration.
- **The coverage floor is never lowered to land a change.**
- **Each fact is written in exactly one place.** See _Documentation_.

## Commands

```sh
npm install

npm run dev             # the dev server, with the golden hikes at /thumseeWalkFixture0001, /make and /edit, and the documents at /privacy/index.html
npm run dev:worker      # the build behind the real Worker, reading CloudKit; needs .dev.vars
npm run lint            # Prettier, ESLint and Stylelint
npm run format          # let Prettier and Stylelint fix what they can
npm run check           # types, in .ts and in .svelte; warnings fail
npm run analyze         # Knip: unused code and dependencies, then import cycles
npm run test:unit       # Vitest with coverage; fails under the floor
npm run test:e2e        # builds the sketch map, then Playwright with the network shut
npm run test:e2e:live   # the one suite that draws the real map, from tiles.openhikes.app
npm run verify          # lint, check, analyze, test:unit and test:e2e

node scripts/share-fixtures.ts   # writes the golden share documents
node scripts/square-fixtures.ts  # writes the golden squares, read from the tile server
node scripts/carto-points.ts     # copies the point table and icons out of the iOS app
```

- `npx vitest run src/lib/hikes` narrows the unit tests to a folder, and
  `npx playwright test e2e/viewer.e2e.ts --project desktop` narrows the
  browser tests to a file and a window size.
- `npx playwright install chromium` once, before the first browser run.
- CI (`.github/workflows/ci.yml`) runs `lint`, `check`, `analyze`,
  `test:unit` and `test:e2e`. None of them reaches the network, so
  `test:e2e:live` is a local check: run it after changing a `maplibre-*`
  adapter or anything under `map/style/`.
- **CI is the only deploy.** On a push to main that passes every check, its
  `deploy` job builds and runs `npm run deploy`, which serves `build/` and the
  Worker at openhikes.app as `wrangler.jsonc` says. It reads two repository
  secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- **The bucket for Android's links is made once**, with
  `npx wrangler r2 bucket create openhikes-links`, before the first deploy
  that names it. It has no public address: only the Worker reaches it.
- **The CloudKit token is the Worker's, not CI's.** It is set once with
  `npx wrangler secret put CLOUDKIT_API_TOKEN` and survives every deploy. On a
  laptop it lives in `.dev.vars`; `.dev.vars.example` says where one comes
  from.

### Static analysis

Each analyzer is a gate, and each has a counterpart in the iOS app's tooling:

| Tool           | What it holds the code to                                                                                                                 | Configured in                  | iOS counterpart                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------- |
| ESLint         | typescript-eslint's strict, type-aware rules; the boundaries under _Architecture_; size and complexity limits; American spelling in names | `eslint.config.js`             | SwiftLint                        |
| Stylelint      | The standard rules, and no color written outside `tokens.css`                                                                             | `stylelint.config.js`          | SwiftLint                        |
| Prettier       | One formatting                                                                                                                            | `prettier.config.js`           | —                                |
| `svelte-check` | Types in modules and templates; unused CSS selectors                                                                                      | `tsconfig.json`                | The compiler, warnings as errors |
| Knip           | No unused file, export or dependency, and no import cycle                                                                                 | `knip.jsonc`                   | Periphery                        |
| CodeQL         | Security faults, on GitHub                                                                                                                | `.github/workflows/codeql.yml` | CodeQL                           |

- **The size limits are the iOS app's**: a function of 60 lines, a file of
  500, a complexity of 12, five parameters. A module that meets one is doing
  two jobs.
- **An export that nothing imports is not exported.** Knip reports it, in a
  suite's helpers as much as in the app.
- **Silence a rule on the line, with the reason**
  (`// eslint-disable-next-line <rule> -- why`), never for a file. An ignore
  entry that no longer matches anything fails `analyze`.

## Architecture

### Two runtimes

- **The page** is a single-page app, drawn in the browser: `src/routes` and
  `src/lib`.
- **The Worker** (`src/worker/`) sits in front of it on Cloudflare, for the
  paths that need a server:
  - `/api/weather`: the forecast and official warnings for a route midpoint.
  - `/api/photos` and `/api/places`: Commons photographs and Wikipedia extracts.
  - `/api/search`: place and trail names from the OpenStreetMap index in D1.
  - `/api/hikes/<id>`: a shared hike's document, read from the bucket Android
    shares to or from CloudKit, and checked. The Android app saves and stops
    its links here too, with `PUT` and `DELETE` (_Sharing from Android_).
  - `/<id>` and `/<id>/edit`: the page's shell, with the hike's title and
    link-preview tags written in.

  Everything else, `/_app/`, `/map/`, the documents and the About page, is
  served as static files without it (`run_worker_first` in
  `wrangler.jsonc`). The Worker reads a hike through the same `hikes` domain
  the page does, and also uses its general geodesy; `npm run lint` holds
  it to that.

### Worker APIs

- Each name under `/api/` has a module and one entry in the table in
  `router.ts`. Only the requested module opens its bindings. It takes a
  `Runtime` with its bindings, fetch, clock and cache. Keep a missing secret
  local to the service that needs it.
- Give each service a limiter with its own namespace in `wrangler.jsonc`.
  Use a 60-second period for every binding to match `Retry-After`.
  `budget.ts` counts by network. Link previews spend the same budget as
  document reads, so neither can use up the budget for stopping a link.
- `api.ts` writes failures as a status and a JSON `problem`, with
  `Retry-After` for temporary failures. Only `edge-cache.ts` keeps results,
  by the endpoint's own key and lifetime. Keep no refusals. An absent or
  unreadable hike is a lookup result and lives at the edge for one minute.
- Keep request URLs, search text and coordinates out of logs and analytics.
  Send private inputs in a POST body and use a keyed digest for private
  cache names as described in `edge-cache.ts`.

### Wikimedia

- Use same-origin JSON POST for both lookups to keep map squares and
  language preferences out of URLs. Send `{"square":12345}` to
  `/api/photos` with a single ID from `general/photo-square.ts`.
  Each answer holds `photos` with camera coordinates and a Commons page
  ID. Filter for the area or distance from the trail in the page. Never
  send the line. A miss costs one geosearch and at most one batch of
  file descriptions.
- Send `{"languages":["de-DE","fr"]}` to `/api/places/Q42` for example.
  The first two supported preferences and English select one article.
  The `article` and the Wikidata P18 `photo` can each be null. Show
  Wikipedia’s credit, article and license links alongside the extract.
  Show every photo with its author, license and Commons page. When the
  optional image lookup fails, a credited extract still returns with
  `photo: null`, `photoIncomplete: true` and `retryAfterSeconds`.
  Do not cache that partial result. An ineligible image is simply null.
- Fetch the returned `thumbnail` and `image` paths as given. Only
  `GET /api/photos/<ticket>/250` and `/960` (or HEAD) can read a picture.
  Tickets bind the source revision and credit with `CACHE_KEY` for a day.
  After each uncached JPEG download, one more Commons query verifies
  both. On 409 (`photoChanged`), omit the picture. The edge keeps successful
  lookups for six hours and JPEGs for a day. Keep no local copies.
- Initialize the separate three-row table in `WEATHER_BUDGET` once with
  `scripts/wikimedia-budget.sql`. All Wikimedia hosts share these anonymous
  slots and counters. No queries or visitor details go in the table.
  Queue image loads in the page, at most three at once, and honor
  `Retry-After` on 429 and 503. An empty array or null is an answer.
  A refusal is never cached as one.

### Weather

Shared hike and waymarked trail detail screens alone send a same-origin
`POST /api/weather` with a JSON body containing `latitude` and `longitude`,
rounded to hundredths of a degree. Use the point halfway along the route
by distance, skipping gaps. Keep the forecast optional.

Use [Open-Meteo’s free API](https://open-meteo.com/en/terms) only while the
site remains noncommercial. The Worker requires a dedicated random
`CACHE_KEY` secret for private forecast cache names. Initialize the
`WEATHER_BUDGET` D1 binding with `scripts/weather-budget.sql` once.
Reserve each outbound forecast call before sending it, even if it fails.
Only aggregate counters go to D1. Never cache the U.S. National Weather
Service warnings with the forecast. Cache successful checks separately for
at most 30 seconds. Only check for them within Android’s
coverage outlines, and distinguish failed checks from empty results.

### Place and trail names

Use a same-origin `POST /api/search` with `Content-Type: application/json` and a body such as
`{"q":"Grossglock","near":{"latitude":47.3,"longitude":12.9}}`. Use the map
center only for ranking. Round both degrees to tenths **before** sending, or
omit `near`. Keep the body within 1 KiB, the name within 96 UTF-16 units and
eight words, with at least two letters or digits after folding. The answer
has `places` and `trails`, up to five each. Each carries its OSM `id` (type
letter and digits), `kind`, local `name`, `latitude` and `longitude`. A trail
also carries its numeric `relationId`, and its coordinate is the box center
used by the trail library. Nothing is cached or sent to a search provider.

When reopening a drawing, first match stops against the places archive.
For remaining stops, POST only one quarter-degree area token per request
to `/api/search/square` as `{"square":"q548x768"}`. Use the same private
JSON checks and search budget. Match the public names locally. Bound both
archive and name lookups to 16 squares each and signal incomplete recovery.
Keep existing waypoints, but only offer additions within the iOS GPX
import limit. If a drawing exceeds it, warn before exporting all stops.

Rebuild alongside the tile archives from **the same planet and trail cells**.
Use osmium-tool and Python with osmium 4.3.2. Work outside the checkout for
data and SQL. Both filters retain geometry references, even on multipolygons.
For a pilot use a country extract and the corresponding subset of cells.

```sh
python3 scripts/test-named-places.py
sh scripts/filter-names.sh "$PLANET" "$WORK"
python3 scripts/named-places.py "$WORK/named.osm.pbf" > "$WORK/places.jsonl"
node scripts/search-index.ts "$WORK/places.jsonl" "$CELLS" "$WORK/sql"
```

Import the numbered files **once in order** into a new, empty, dated D1
database. Check locally first with `npx wrangler d1 execute NAMES --local
--file "$file"` per file. For a release, create the next database with
`npx wrangler d1 create "openhikes-search-$DATE"` and run
`npx wrangler d1 execute "openhikes-search-$DATE" --remote --file "$file"`
per file. Start fresh after an uncertain import. Count distinct IDs since each alias has a row. Verify counts, multilingual
prefixes and trail IDs against that release before switching the name and ID
of `NAMES` in `wrangler.jsonc`. Keep the previous database through rollout for
rollback, then remove it. Only CI deploys the binding change.

### The documents

- **The privacy policy, the terms and the support page are plain HTML in
  `static/`**, with no script: `static/privacy/`, `static/terms/` and
  `static/support/` in English, and `static/<language>/…` in each of the
  iOS app's eighteen translations (`cs`, `de`, `el`, `es`, `fr`, `hr`,
  `hu`, `it`, `ja`, `nl`, `pl`, `pt-BR`, `pt-PT`, `ro`, `ru`, `sv`, `tr`,
  `uk`).
  They are served at `/privacy/`, `/de/privacy/` and so on, and share
  `static/documents/`: one stylesheet and the icon.
- **They are the source of truth for both apps**, one page per document.
  The privacy policy and the terms each have separate parts for iPhone,
  iPad and Apple Watch (`#ios`), Android and Wear OS (`#android`) and the
  website (`#web`), followed by sections common to both apps. The support
  page answers the Android app in a section of its own (`#android`).
  The Android parts say only what the Android repository
  itself says, in its `docs/privacy-policy.md`, `docs/terms.md` and README.
- **A website feature that adds a request or keeps data updates the website’s
  part of the privacy policy in the same pull request**, in every language,
  before it ships. Say what is sent, to whom and what is passed on, what
  stays in the browser or on the server and how it is removed. Update the
  website’s credits in the terms with any new source.
- **The iOS app's page is `static/about/`**, at `/about/`: the App Store
  listing's marketing URL, in English only, with its pictures in
  `static/about/images/`. It loads nothing from anywhere else and runs no
  script. Its screenshots are copies of App Store frames, which the iOS
  repository's `Screenshots/README.md` (_The About page_) says how to remake.
  Copy only the frames shown on the page. Omit the map chooser frame
  advertising OpenHikes Pro, even if the app's export includes it.
  It shares nothing with the documents, and links them in English.
- **The iOS repository keeps no copy.** Its `docs/` folder only forwards
  every address GitHub Pages served (`zsomborrajki.github.io/OpenHikes/…`),
  which earlier builds and listings link, to the same page here, so a page
  that moves here needs no change there.
- **A document is never taken for a hike, nor a hike for a document.**
  `run_worker_first` sends a document straight to the static files, which
  redirect an address without its last slash to the one with it, and the
  Worker hands on whatever of a document still reaches it. A link id is one
  segment of 22 letters and digits, which no document address is.
- **`src/documents.test.ts` checks them**, run by `test:unit` and so by CI.
  It grew out of the iOS repository's `Scripts/check-legal-pages.sh`, which
  holds a translation to its language and its original's date, and takes in
  the support page and what the pages link: each of the eighteen languages
  above has all three pages and no other folder holds one, every translation
  of a document has the English page's headings and anchors and as many
  paragraphs and list items, the privacy policy and the terms carry one date
  and the same date in every language, and show the day it names,
  every page links every other language and lists every language's address,
  every link reaches a page, a file or an anchor that is there, and a link to
  another document stays in its language. So a change to a document is made in
  English and in every translation at once, in each language's own form of
  address and quotes, and moves the date in all of them.

### One window

The page is one window-sized map with a glass panel over it. `AppShell` draws
both and is the only code that measures the window. `panelLayout` decides the
shape: a panel beside the map where there is room, a sheet with detents over
it on a phone. The shell keeps the preferred width in page memory, clamped
for the current window. It reserves room for a previous trail list and
the measured height of the elevation chart when they fit beside the
panel. The chart keeps its focus as it moves. Every route is a screen inside the panel, so the map outlives
navigation.

### Folders are product domains

`src/lib` is organized by what the code is about, as the iOS app is, and the
dependencies between folders point one way:

| Folder       | What it owns                                                                                      | May import                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `general/`   | Geodesy, formatting, and what every domain needs                                                  | nothing                                                                         |
| `design/`    | Tokens and the handful of components every screen is built of                                     | nothing                                                                         |
| `tiles/`     | The tile server: its manifest, its squares, and the format they are packed in                     | `general`                                                                       |
| `map/`       | The map port and what it reports, the scene, the route color scale, the style and the two maps    | `general`, `tiles`                                                              |
| `routing/`   | OpenStreetMap's trail graph, what a line runs on, and a leg routed over it                        | `general`, `tiles`                                                              |
| `elevation/` | The heights under a line, from the elevation squares, and what it climbs                          | `general`, `tiles`                                                              |
| `hikes/`     | What a shared hike is: the share document, its figures, steepness and trail, GPX, and its screens | `general`, `design`, `map`, `routing`, `elevation`                              |
| `places/`    | OpenStreetMap places, their cards and GPX waypoints                                               | `general`, `tiles`, `design`, `map`, `hikes`                                    |
| `trails/`    | OpenStreetMap’s waymarked day hikes, read from the trails archive                                 | `general`, `tiles`, `map`, `design`, `hikes`, `elevation`                       |
| `maker/`     | The trail maker: a trail drawn stop by stop, its legs, its link, and its screen                   | `general`, `design`, `map`, `hikes`, `routing`, `elevation`, `places`, `trails` |
| `editor/`    | Edit Route: a line cut and changed step by step, its figures, its link, and its screens           | `general`, `design`, `map`, `hikes`, `routing`, `elevation`                     |
| `shell/`     | The window: panel, sheet, layout rule                                                             | `general`, `design`, `map`                                                      |
| `library/`   | My Hikes, local hike records and storage                                                          | `general`, `design`, `map`, `hikes`, `routing`, `trails`, `maker`, `editor`     |
| `app/`       | The composition root                                                                              | everything                                                                      |

A folder that outgrows one level nests by job (`hikes/gpx/`, `map/style/`),
and a folder's root holds what its subfolders share. Reach another folder
through `#lib/`; relative imports stay inside a folder.

### Kinds of module

The file name says what kind of module a file is, and the kind says what it
may depend on:

| Kind        | Name              | What it is                                                             | Must not touch                                                                                                                       |
| ----------- | ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Domain      | `*.ts`            | Pure functions, plain data, and ports                                  | Svelte, models, components, adapters, the browser's state                                                                            |
| Model       | `*.svelte.ts`     | Observable state over the domain, as a class                           | Components, adapters, the browser's state                                                                                            |
| Component   | `*.svelte`        | What is drawn. Takes props, reports through callbacks                  | Adapters, the router                                                                                                                 |
| Adapter     | `adapters/*.ts`   | The one user of a vendor library or a browser API                      | Models, components                                                                                                                   |
| Composition | `app/*.ts`        | Builds the models from their adapters, once                            | Components                                                                                                                           |
| Route       | `src/routes/**`   | Hands a screen its model, its links and its callbacks                  | Adapters                                                                                                                             |
| Worker      | `src/worker/*.ts` | Answers links, search, weather and Wikimedia. `index.ts` is its wiring | `design`, `tiles`, `map`, `routing`, `elevation`, `library`, `places`, `trails`, `maker`, `editor`, `shell`, `app`, Svelte, adapters |

- **A domain module is handed what it needs.** No `window`, no `fetch`, no
  `Date.now()`, no `crypto`: anything ambient arrives as a parameter, so a
  test decides it. The Worker's modules are written the same way, with
  `fetch`, the cache and the static files handed in.
- **A model is a class with `$state` fields behind getters.** Nothing outside
  it writes its state. Its methods answer with an outcome, not an exception,
  when its source fails: the screen that asked has to say something either
  way.
- **A screen component chooses its messages and takes typed problems**, such as a
  `LoadProblem`, never a ready-made sentence.
- **A route is wiring.** It reads the app from context (`useApp()`), sets what
  the map shows, and passes `resolve()`d links down. Logic worth a test lives
  in `src/lib`.

`eslint.config.js` turns both tables into `no-restricted-imports` rules, with
the reason in each message. Change the tables there and here together.

### Ports and adapters

A port is an interface in the domain. `app/composition.ts` is the only module
that picks its adapter.

| Port               | Declared in                   | Adapters                                                     |
| ------------------ | ----------------------------- | ------------------------------------------------------------ |
| `Media`            | `places/photos/media.ts`      | `HttpMedia`                                                  |
| `Locate`           | `map/map-controls.ts`         | `browserLocation`                                            |
| `HikeLibrary`      | `library/hike-library.ts`     | `IndexedDBHikeLibrary`, `InMemoryHikeLibrary`                |
| `MapSurface`       | `map/map-surface.ts`          | `MapLibreMapSurface` (the OpenHikes map), `SketchMapSurface` |
| `SharedHikeSource` | `hikes/shared-hike-source.ts` | `HttpSharedHikeSource`, `InMemorySharedHikeSource`           |
| `FileSaver`        | `general/file-saver.ts`       | `BrowserFileSaver`                                           |
| `SquareSource`     | `tiles/square-source.ts`      | `HttpSquareSource`, `InMemorySquareSource`                   |
| `Inflate`          | `tiles/packed-bytes.ts`       | `inflateRaw`, the browser's `DecompressionStream`            |
| `XmlParser`        | `hikes/gpx/gpx-reader.ts`     | `domXmlParser`, the browser's `DOMParser`                    |

- **Add a port when a second implementation exists**, counting a suite's
  stand-in. Not before.
- **A port with two adapters gets a contract suite**
  (`shared-hike-source.contract.ts`, `square-source.contract.ts`), which each
  adapter's own test file runs against itself. A new adapter is done when the
  contract passes.

### The map

Screens describe the map; they never touch it.

- A route builds one `MapContent` (lines, pins, a frame) with a pure function
  such as `hikeMapContent`, and hands it to `MapScene.show`.
- `syncScene` carries the scene to the `MapSurface` in separate effects, so a
  scrub moves the dot and redraws no line, and a panel that changes size moves
  the insets and nothing else.
- `MapSurface` is imperative on purpose, as the iOS app keeps MapKit behind
  `MapView.Coordinator`. Nothing reactive sits between a pointer event and the
  dot it moves.
- **The map is the iOS app's OpenHikes map in light and dark**, drawn by
  MapLibre GL JS from the owner's tile server, tiles.openhikes.app, and from
  nothing else:
  - `map/style/` ports the app's rules, OpenStreetMap Carto's look, into a
    style built in code. Each table cites the Swift file it is copied from,
    and `openhikes-style.test.ts` checks both palettes against MapLibre's
    style specification. `dark-palette.ts` replaces Carto colors by role,
    with the app’s Oklab rule for unnamed colors. Carto icons take the
    same palette, using their original alpha masks.
  - MapLibre takes only 512-pixel vector tiles, so its zoom is Carto's less
    one (`mapZoom`), and what first appears in an archive's tile shows one
    zoom later than on the phone.
  - The text is set in the browser's own fonts, so there are no glyphs.
  - The point icons are Carto's, copied with the point table out of the iOS
    app by `scripts/carto-points.ts` into `static/map/icons/`.
  - The archives are the ones the server's manifest names, by the app's own
    rule (`tiles/tile-manifest.ts`).
- **The map controls live with the map.** Both surfaces zoom about the
  uncovered middle and report the camera for the scale and the accuracy
  circle. Fit to Trail frames the current line and pins. My Location on the map asks
  for one fix per press, kept apart from the trail. Only My Location in
  the stop search adds a fix to a trail, its link and the GPX track.
- **Hiking Routes** is a local vector source under the hike. A dedicated
  worker reads the routes archive through its own square source and tiles
  the four degree grids on demand. MapLibre schedules those tiles. Each
  camera settle retries the incomplete ones. Turning the layer off drops
  the worker and its indexes. Strokes follow HikingRoutesStyle.swift and
  Android’s light palette, including teal for local routes. A press goes
  to a screen’s own lines and drawing first. Shift and an arrow pan in small
  steps so Enter can reach a marked line too.
- **The sketch map stands in where the real one cannot be.** It is what the
  browser suites build (`MAP_ENGINE=sketch`, see `src/env.ts`), and what a
  browser without WebGL2 gets. It draws a hike to scale on a blank sheet,
  which is why a pin there is an element with a role and a name. The real
  map's pins are too.
- The hike's own color is data, carried in the document; the colors of pins,
  the dot, a line with no color of its own and the route scale are design
  tokens, read by both adapters. Map Modes starts in Automatic on each
  page load, following the browser until Light or Dark is chosen. The map
  and route scale follow that choice while the panel follows the browser.
  As in the app, a route has a black edge on light ground and a white one
  on dark ground. Changing appearance updates paint, icons and line colors
  in place, keeping the camera, markers, units and hiking route worker.
- **A line can be shaded.** A `MapLine` can carry `stretches`, each in a
  step of the route scale (`route-shade.ts`, the app's `RouteShade`) rather
  than a color. The real map fades where two stretches meet, as the app does
  (`shade-blends.ts`); the sketch map draws each stretch as a path of its
  own.
- **A line has a role and a pattern.** A route is drawn solid, or in the
  app's long dashes for a leg no path joins and its short ones for a leg
  being routed; a way a route could take instead is drawn wide and faint
  under every route, in the route's color at 40%, as the app draws one. What
  an edit cuts off is gray under the route, and the stretch it works on is
  in the app's orange dashes over everything.
- **The map reports what is done to it**, through the `MapInteraction` a
  `MapContent` carries: a press on bare map, a press on a `pressable` line
  with where the press itself was, and a `draggable` marker taken in hand,
  let go, or moved by an arrow key, each once. A screen that only shows
  hands over `NO_INTERACTION`. Both maps find the line pressed on the
  screen, within a few pixels (`line-hit.ts`), and take the keyboard the
  same way (`map-keys.ts`): Enter presses the middle of what the panel
  leaves uncovered as a click there would, which a ring marks while the map
  has the focus, an arrow key never moves a marker out of it, and on a
  handle steps it along its line instead.
- **A marker is kept by its id** (`marker-diff.ts`, `adapters/map-pins.ts`):
  one shown already is moved where it stands, never drawn again, so a stop
  being dragged stays under the pointer while a leg lands, and a stop moved
  by the arrow keys keeps the focus. A pin let go stands where its marker
  does once the drop is reported, so a drop the screen does not take leaves
  no pin where nothing is. A marker that can be dragged is a button: a stop,
  a handle on a cut, or the spot a route is pulled through.

### Places

- A shared hike or a day hike can ask for places within 50 m, 500 m or 1 km of the walked line or in the visible area. The places archive files each OpenStreetMap element in every one-degree square its box touches. A search reads the squares together and keeps each element once. The golden squares under Thumsee and Haßloch come from the local tile build (`places/fixtures/README.md`).
- The list and the map pins open the same card. Places added to a GPX download stay in memory while the hike is open and never change the link.

### Waymarked trails

- The map reports the uncovered rectangle to `MapScene` once the camera
  settles, separately from the scale and location that follow every move.
  `/` and `/trails` share one list that asks about its first usable rectangle
  and then only on request. On `/` a change of position replaces the current
  fragment with the last search and a separate `map=` center and zoom.
  The center uses the same precision as a search. The camera in the
  address opens once. Back from a planner uses the exact view and last
  answer kept in page memory.
  `trail-search.ts` splits a search at the date line and sets the app’s
  limits. `TrailBrowser` cancels a superseded request or one left behind.
- The trails archive files a waymarked day hike under the middle of its box,
  so the page reads past the edges. It joins the lines that touch the
  search area once per search, keeping their lengths, facts and packed
  coordinates. Decoding and joining yield between relations so input can
  interrupt a large search. Only the displayed page expands its lines
  back into coordinates. Filters
  and sorting run on that set before the page limit, without reading any
  more squares. A failed square leaves a partial
  answer, or no answer if every square failed.
- The `#search=` fragment remembers the last requested rectangle, center,
  filters and order. The search rounds the rectangle outward and its
  center to thousandths of a degree. A link searches that same area on
  another screen even when the map fits more around it.
- A row and its line open the same detail. The fragment of
  `#<relation>@<latitude>,<longitude>` on either path carries the relation and its
  box center. A reload checks that cell first. On a miss it checks the cell
  and its neighbors together in a single build of the archive. Only
  a complete search can say a trail is gone. Heights and the trail graph
  are read only for the open trail. Shallow navigation keeps the previous
  results and camera in memory through the detail and Edit Route. An edit
  of a waymarked trail lives only while the editor is open.

### The trail graph

What a line runs on is OpenStreetMap's, read as the iOS app reads it.

- The tile server's routing archive holds the trails and the roads that join
  them, a square for each slippy-map tile of zoom 12. `routing/` reads the
  squares of the regions a line's points fall in, and merges them at the
  nodes they share (`trail-graph-loader.ts`).
- A line is measured against the trails alone, in one walk that gives its
  surfaces, its SAC grades and the stretches of each surface and grade
  (`trail-breakdown.ts`).
- A graph with a region missing measures nothing (`hikes/hike-trail.ts`).
- The page measures the trail under the hike on show once each time it opens
  (`HikeTrailAnalysis`). The Difficulty coloring and the Trail card both read
  that one measurement, so a stretch drawn yellow is the yellow share of the
  card's bar, and neither shows anything until it is in.
- A drawn leg is routed over trails and roads both, the roads costed higher,
  in the regions along the straight line between its ends
  (`trail-leg-router.ts`). The router keeps the regions it has read, its
  answers, and the index of the last graph it routed over, so a trail of
  twenty stops reads each square once. A leg whose squares take longer than
  the app waits on them is refused, as one a region could not be read for is,
  and Try Again asks the server again at once.
- A junction is a node three trails leave, and a line passes one within 15 m
  of it (`trail-junctions.ts`): what a pull on a line in the editor is
  bounded by.

### The heights

- A line with no heights of its own takes them from the tile server's
  elevation archive: the Copernicus DEM's posts, an eighth of a degree a
  square (`elevation-square-grid.ts`). A height between posts is the plane
  through the four around it, and a line crossing ground with no height has
  no climb at all (`line-elevation.ts`).
- What a line climbs is counted by the app's own accumulator, and how long
  it takes by DIN 33466 (`hikes/walking-time.ts`), so a line adds up the same
  on both.

### The trail maker

- The drawing is a value (`trail-draft.ts`): every edit answers a new one,
  or the same one when nothing changed. `TrailMaker` holds it, asks the
  router about its legs one at a time, and asks for its climb once the
  drawing has stood still. It is handed the router, a height reader, a
  scheduler, a clock and a maker of ids, as a domain module is handed
  anything ambient.
- Draw keeps the ink in the map adapter until lift. The app’s
  `TrailStrokeMatcher` scores whole walks over the router’s walking index.
  `trail-trace-plan.ts` cuts the chosen walk at named places, loop points
  and every 8 km at most. Loose stretches keep their bends between stops,
  dashed, even if the router could join their ends by another path.
  Hold strokes in drawing order while matching. After a stop edit,
  lift the strokes from the newest back to the first changed line. Only
  those lifted can still take a match. Undo can resume a canceled match.
- Undo and Redo keep drafts in memory for the open drawing. The router’s
  answers stay with the drawing across changes, so going back to a leg that
  has since been answered uses its route with the choice made at that step.
  A new edit takes away Redo. A routing or elevation answer leaves it alone.
- `/make` reads the drawing from the address's fragment (`drawing-link.ts`)
  once as it opens, and writes it back after every change, replacing the
  history entry, so a reload or a link sent on draws the trail again and the
  back button leaves the maker. It reads the address the browser shows
  (`page.shallow`), which is what Back brings the page back to. A drawing
  holds no more stops than its link does. Stop-only links retain version 1
  (`draft-link.ts`). Version 2 also holds the drawn legs, with up to 4096
  interior points, and the coordinates of places used to name drawn stops.
  The drawing leaves as a GPX file:
  the one way a trail made here reaches the app.
- Choosing a stop by name, coordinates or My Location fills the selected
  field and frames the stops. The map’s place cards use the same screen
  distance as a click on a leg. Only coordinates enter the fragment.
  On reopening, look for matching names in place squares. Named places
  become GPX waypoints, with room for optional places near the line.
- The map frames the stops and drawn ways a link opened with, once; the camera does not
  chase every stop put down (`maker-map-content.ts`).
- The line is colored as a hike's is, from what is there already
  (`trail-shading.ts`): by difficulty from whatever of the regions under it
  the router holds, read without a fetch, and by steepness from the heights
  read for the climb. A leg drawn straight for want of a path is colored by
  neither.

### The route editor

- An edit is a value (`edit-session.ts`), as the app keeps it: the line the
  editor opened, the steps made on it in order, and two cuts. The edited line
  is derived from them, never patched. Each track keeps its own history of
  steps and cuts, including Start Over. Picking a stretch previews a change
  until a step is made. A step is made on the line the cuts
  leave, the cuts kept as a step of their own first. `RouteEditor` holds the
  edit and makes one change at a time: Follow Trails, Close Loop and a pull
  ask the trail maker's router, and an answer lands only on the edit it was
  asked about. Follow Trails tells a stretch no mapped trail joins from one
  whose trails could not be read, and asks the server again on its next try.
- `/<id>/edit` opens a shared hike's line, the one the viewer has already
  when it comes from the hike, as far as the address's fragment had edited
  it, and writes the edit back after every change as the maker does
  (`edit-link.ts`). `/edit` opens a line of a GPX file chosen or dropped
  anywhere on the page (`hikes/gpx/gpx-reader.ts`, which reads a file as the
  app's importer does), turning one past the app's limit away before it is
  read.
- The map draws the edited line itself (`editor-map-content.ts`): what the
  cuts keep, what they cut off, the stretch picked out, a handle on each
  cut, and the spot a pull goes through. It frames the line and its places
  once as it opens, as the hike's screen does, so the camera stays put going
  from a hike to its editor.
- A pull starts with a press on the line, which takes hold of it between
  the junctions either side, or 250 m either side where none is known; the
  spot it shows is dragged to where the line should go, and stays on the new
  line for another drag.
- The app's own figures stand while the line is as it opened; once a cut or
  a step changes it, the edited line is measured by the app's rules for a
  saved edit (`edited-figures.ts`).

### High-frequency state stays in a leaf

The iOS app's render-isolation rule, which Svelte makes cheap but not
automatic. State that changes on every pointer event belongs to the component
that draws it, or to a model field only that component's effect reads: the
chart's scrub (`ElevationChart`), the sheet's drag (`Panel`), the map's
highlight (`MapScene.highlight`), the trimmer's handle under a pointer
(`TrimChart`, whose strip follows it too). A stop or a handle dragged across
the map is the map adapter's own until it is let go, and the drawing or the
edit hears of it as it is taken and once more where it is let go.

## Conventions

- **An import names its file, extension included** (`./route.ts`,
  `#lib/map/map-scene.svelte.ts`). `#lib` is a Node subpath import, which
  resolves no extensions.
- **Names follow the iOS app** where the two mean the same thing: `route`,
  `RouteProfile`, `HikeLink`. A file header says so when a module is a port of
  the app's.
- **Numbers that must agree with the app are the app's**, each with a comment
  saying so: the Earth radius, the 3 m climb threshold, the 128-character
  title, seven decimals in a GPX coordinate, every limit of the share
  document, the windows, thresholds and shortest stretch steepness is
  measured by, the reach of a fade between two shades, every constant of the
  trail graph, its breakdown and the leg router, every constant of the
  elevation squares, DIN 33466's paces, every constant of Edit Route and its
  moving time, and the GPX importer's limits.
- **Copy is a simple explanation.** An empty state says what is missing and
  what to do next. `general/catalogs/en.json` defines the keys. Each language
  of the documents has a matching catalog with the same placeholders. Give
  translators whole sentences and use the language’s cardinal plural forms
  for counts. Keep user text and provider names intact.
- **The layout owns the language choice.** Load the first supported browser
  preference or English. A choice in the panel lasts through navigation
  until reload and updates the existing screen and map. Browser regions
  still decide unit defaults. Keep the choice out of links, storage, files
  and API requests. A failed switch leaves the current catalog in place.
- **Figures are formatted per locale** through `general/formatting.ts`.
  Road distances, elevation, speed and wind follow the browser region’s road units.
  Temperature follows its weather units independently. The Units controls
  in the panel override either until reload. Links, files, measurements and
  requests keep their original units. The figures a hike shows are the app's own, as the document
  carried them; what a document leaves out, and a line the editor changed,
  the web measures by the app's rules (see _The iOS app_).
- **Styles are scoped to their component and name tokens**, never values.
  `design/tokens.css` is the only place a color, a size or a timing is
  written, in light and dark. The one exception is `map/style/`, which
  copies Carto's colors and widths from the iOS app as data.
- **Comments say why.** A file header argues for the design when the design
  needed arguing. No comment repeats the code.
- **The oldest browser is Safari 18**, the one the iOS app's own floor ships
  with. CSS or JavaScript newer than that comes with its fallback.

### Accessibility

- A control is found by its role and name, in the suites as by a screen
  reader. If a test needs a test id, the control is missing a name.
- A composite row is one element with one name.
- A screen names its page. `ScreenHeader` writes its title into the page's,
  which is what a screen reader is told after a link, and what a tab and a
  history entry show.
- Whatever a pointer can do to a custom control, the keyboard can too: the
  elevation chart is a slider, a segmented control is a group of radio
  buttons, and the sheet's grabber is a button. On the maker's map, Enter
  puts a stop in the middle of what the panel leaves uncovered, into the leg
  there if one is, and a stop is a button the arrow keys move; the panel's
  rows move a stop up or down the route, or take it out, and a button under
  a stop takes each other way its leg is offered. In the editor, each end of
  the trimmer is a slider, a handle on the map is a button the arrow keys
  move along the line, named as the map's (“Start handle on the map”) so it
  is not taken for the slider, and Whole Route is a menu button with menu
  items. Taking hold of the line for a pull is a pointer's alone, as in the
  app, with Change a Stretch its keyboard's way; once it is held, the arrow
  keys move the spot, and each move pulls the line.
- A button that moves or takes away its own row hands the focus on to the
  control that does the next thing there, so the keyboard never falls back to
  the top of the page. A control that is only held for a moment, as the
  editor's rows are while a way is found, is `aria-disabled` rather than
  disabled, so it keeps the focus.
- Honor `prefers-reduced-motion`, `prefers-reduced-transparency` and
  `prefers-color-scheme`. The tokens do, so a component that names tokens
  does; the map frames without animating for someone who asked for less
  motion.
- The accessibility suites in `e2e/` audit every screen and every state of a link
  with axe, and the documents in English and in two translations. A new
  screen joins them in the same change.

### Tests

- **Unit tests sit beside their subject** (`route.ts`, `route.test.ts`), one
  `describe` per file. A test name is a sentence about behavior.
- **A suite builds its subject from stand-ins**: an in-memory adapter, or a
  double written in the test file (`ScriptedSource`, `RecordingSurface`,
  `MemoryCache`). Shared values live in a `*.fixtures.ts`.
- **The golden documents are the contract's examples.**
  `src/lib/hikes/fixtures/*.share.json` are what the suites open, here and in
  the browser, and what the iOS app's encoder tests compare against.
  `scripts/share-fixtures.ts` writes them.
- **The golden squares are the server's.** `src/lib/routing/fixtures/*.bin`
  are the routing archive's squares under the golden hikes, cut to the ways
  near them, which is all a breakdown of either reads, and the square the leg
  router is pinned on, cut to the ways its legs reach.
  `src/lib/elevation/fixtures/*.bin` are the elevation archive's squares
  under the golden hikes and the points the app's reading was checked at,
  every post further away made one with no height.
  `src/lib/trails/fixtures/*.bin` are whole squares of waymarked day hikes.
  `scripts/square-fixtures.ts` writes them from the live server, and the
  READMEs beside them say which archive, and whose data it is.
- **A suite that tests effects or the DOM starts with
  `// @vitest-environment jsdom`.** The default environment is Node, where
  Svelte compiles for a server and no effect ever runs.
- **Wait on the effect.** A double hands back a promise that settles after
  its subject has seen the answer (`ScriptedSource.answer`); a browser test
  awaits a locator.
- **A check that cannot fail proves nothing.** Before trusting a new audit,
  guard or analyzer, watch it fail once on a deliberate fault.
- **Browser tests read and press the map through `e2e/support/map.ts`**,
  the one place that knows how the sketch map is built (its lines by role and
  pattern, its markers by name), the elevation chart's colors
  through `e2e/support/chart.ts`, and the Trail card's bars through
  `e2e/support/trail.ts`. They answer the page's request for a hike with
  `serveHike` and `openHike` (`e2e/support/app.ts`), and hand the page a
  GPX file through `e2e/support/files.ts`.
- **Every browser test answers the tile server** with the golden squares of
  all three archives, and ground with nothing on it everywhere else
  (`e2e/support/tiles.ts`). A test that needs the trails' squares to fail,
  to come back or to wait says so with `failTrailSquares`,
  `mendTrailSquares` or `holdTrailSquares`, and no test names the server.
- **The coverage floor** is in `vite.config.ts`, beside the list of files it
  leaves out: ports, plain values, wiring, and the adapters only a real
  browser can run. Anything with logic in it stays off that list.

## Community design (offline only)

The community has no live route, binding, scheduled job or deployment here.
Production reads, uploads and data copies each need explicit approval. Even
a dry run against production is a read. Use synthetic data and separate
in-memory databases as in `src/community/migrations.fixtures.ts`. Proposed
translations of the mirror disclosure stay in
`src/community/mirror/disclosures.json` while it is off. Before enabling
copies, adapt those paragraphs to the approved behavior and move them into
the website privacy sections in every language. Update all policy dates and
move the reference checks with them.

### The gate

Keep the Workers under `src/community/` in this repository so they can use
the same hike checks as the viewer. Give them separate entry points, routes
and bindings. The site Worker, its private links and the apps' existing
CloudKit paths stay as they are. Reserve the more specific upload route for
intake. Never dispatch writes through the reader.

| Worker                | Entry                             | D1 and private R2 bindings                     |
| --------------------- | --------------------------------- | ---------------------------------------------- |
| `openhikes-community` | `openhikes.app/api/community/v1/` | `PUBLISHED`, `PUBLISHED_FILES`                 |
| Intake                | `…/v1/uploads/*`                  | `WAITING`, `WAITING_FILES`                     |
| Review                | Separate Cloudflare Access host   | Both pairs                                     |
| Mirror                | Schedule only, no HTTP route      | Published pair and a read-only CloudKit client |

Each pair is a different database and bucket, with no public bucket URL,
presigned reads or shared object namespace. Apply numbered SQL files in
order from `src/community/published/` to PUBLISHED and `src/community/waiting/`
to WAITING. No service binding from the reader to intake or review. Every
file read, even a resized copy, starts with a live publication and its
approved manifest. Never accept a storage key from a reader.

- `hikes` mirrors CommunityHike. Keep the actual record name as `id`, even
  for early listings, and the original submission name separately. Never
  derive one from the other. iOS 1.8 could publish a submission several
  times under random IDs for either type. Keep each independently, including
  its files, lease and takedown. Only web submissions have unique references.
  New web IDs use a reserved `web-` prefix and
  random names. Refuse collisions. The R2 line contains the checked route,
  notes and places. An outline may be absent. Count only the author's
  photos, in manifest order.
- `contributions` mirrors CommunityPhotoContribution. Each has its own
  publication, credit, blocking ID and photos, and names one hike or an
  OpenStreetMap relation (`osm:r/<decimal id>` in the apps). A photo manifest
  is an array of immutable object references, digests and optional chosen
  coordinates. Use fresh keys per publication generation for originals and variants
  so a delayed cleanup cannot erase a restored mirror.
  Never expose internal keys or submission names in the API.
- `submissions` holds either CommunityHikeSubmission or CommunityPhotoSubmission.
  The latter can supply only photos and their credit, day and target.
  `notices` is CommunitySubmissionNotice, one per complete upload, ordered by
  server time then ID. `decisions` keeps only ID, action, actor and time.
  Times are Unix seconds in UTC and calendar days are YYYY-MM-DD.

### Website preview

Only a sketch build on localhost can open the community preview. The
offline suite in `e2e/published.e2e.ts` starts at `/?community` and
intercepts the reader requests with synthetic examples. The map and
the list share the same visible page. The nearest published hikes go
first and waymarked trails fill the remaining slots. Filter locally,
including blocked authors, before counting. Stop after ten reader pages
and mark an incomplete result. A waymark or loop filter requires facts
that only the waymarked trails carry.

Only canonical `/community/h-<hexadecimal UTF-8 name>` pages with a
successful fresh public read may be indexed in this rehearsal. Before enabling
indexing, review whether consent for existing iOS publications covers search
engines. Keep them out of search indexes until that consent is confirmed.
The standalone
`reader/public-page.ts` handler has no deployed route. Public copies
in the draft library have a distinct published source. The browser
stores each blocked name and pseudonymous ID separately in local
storage. Neither the block list nor the library goes to the reader.

### Reading v1

Browsing is anonymous on all three clients. Require no app identifier,
device ID or account. Return opaque stable author IDs on hikes and photo
sets for local blocking, derived separately from CloudKit creator IDs and
web author credentials. Never index, filter or offer a lookup by author.
Accept JSON and return JSON except for photo bytes. Treat user text as text.

| Relative request                                     | Answer                                                                                             |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `POST near` with `latitude, longitude, radiusMeters` | Starts inside the radius, nearest first                                                            |
| `POST search` with `title`                           | Literal title terms through FTS5, newest publication first                                         |
| `GET hikes/{id}`                                     | Listing, `document` in openhikes.share v1 including notes and places, and first page of photo sets |
| `POST outlines` with `ids`                           | Up to one page of live IDs and their outlines as latitude/longitude pairs or null                  |
| `POST photos` with `listing`                         | Author's set then contributions newest first, including contributions to an OSM relation           |
| `GET photos/{set}/{index}/{width}`                   | Approved zero-based slot as JPEG at 320 or 1280 pixels, resized once in private R2                 |

A listing carries `id, title, authorID, authorName, hikeDate, distanceMeters,
latitude, longitude, photoCount, publishedAt`. A photo set carries its public
ID, author ID and credit, day and ordered photos with optional coordinates.
Encode the set ID as an opaque base64url JSON tuple of kind (hike or
contribution), publication ID and generation. Resolve only that kind and
generation, even when both tables have the same record name.
Pages return `items` and nullable `next`. Accept an optional opaque `cursor`
bound to the query and a `limit` of 1–50 (default 20). Break ties by record
name ascending and resume after the last sort key and name. Reject invalid
coordinates, radii outside (0, 100000] meters and blank queries with 400.
Use 404 for absent or withdrawn records and 429 per network or 503 on
failure with `Retry-After`. Never log request bodies, search locations,
credentials or cursors. Keep searches out of URLs and caches.

Cover the spherical radius box with the half-degree start cells defined in
the migration. Split longitude at the date line, include both boundary
cells there, and take every longitude when the box reaches a pole. Query
indexed cell ranges by latitude band, then use the site's great-circle
distance to filter and sort **before** paging. Join title hits by search ID.
Both paths enforce the same visibility check as a direct read.

The synthetic golden responses in `src/community/reader/fixtures/` are
the client examples. `reader.test.ts` pairs them with their requests to
`readCommunity`. The detail's `photos` is itself a page. An empty author
set is omitted. For each photo, use its set's opaque `id` and its position
in the original array, even when skipping pins or filtering locally.
Encode the hike ID as one URL path segment. Outlines follow request order
once per ID and skip missing or expired IDs. Errors carry the numeric HTTP
status in `problem`.

- Send at most 64 KiB of UTF-8 JSON with `Content-Type: application/json`.
  Omit the cursor on the first request. Title search takes up to 512 UTF-16
  code units and 32 whitespace-separated terms, all of which must match.
  A cursor carries the last sort key and name with a signature over the
  query and both values. The deployed signer needs its own HMAC key.
  The suite uses a deterministic digest stand-in.
- Count requests by the trusted edge's IPv4 address or IPv6 /64 before
  reading the body. Disable request and query tracing before launch.
  Read from primary D1. Both R2 and cache adapters must enforce the
  supplied byte limit while streaming. Check each variant's digest,
  reparse the share through the viewer and recheck all returned generations
  and leases together after assembling a JSON answer.
- Run `COMMUNITY_BENCH=100000 npx vitest run src/community/reader/near.test.ts --reporter=verbose --silent=false`
  for five local runs over 100,000 synthetic starts in one cell. Each
  measures the first two pages of 50 nearest hikes within 100 km and a
  broad title search, including cursor and visibility work. The suite
  reports elapsed milliseconds and statement counts. Only the selected page needs full listing rows. This is a local
  proxy. Before opening reads, repeat at ten times the approved publication
  count and measure D1 reads, latency and Worker limits in development.

### One-way mirror and removal

No CloudKit writes. Installed iOS versions keep their queue and see no
web-only publications. A deletion must reach D1, originals, variants and
the edge within **15 minutes**.

- Serialize five-minute passes. Page CommunityHike and
  CommunityPhotoContribution newest first. Only follow a published reference
  to its submission. Never enumerate submissions, notices or HikeLink.
  Queries can lag. Before deciding a record is gone, including after a
  complete scan, look up its exact public ID. Only an explicit CloudKit
  REST `NOT_FOUND` on that item confirms removal. Then delete it and
  dependent sets immediately, including web sets whose parent expired earlier.
- Renew `verified_until` to ten minutes from pass **start** only after direct
  reads confirm both record change tags (`publication_revision` and
  `submission_revision`), reference, title, count, ordered photo pins and
  all asset checksums and availability. Recheck both revisions after copying.
  A change needs a full validated swap. Missing assets, inconsistent counts,
  timeouts and stale passes cannot renew. Reject expired leases at read time.
  Independently delete expired rows every minute even during outages.
  Web contributions to an expired mirror hike stay hidden by joining the
  live parent on every path including photo reads. Retry direct parent
  lookups until restored or confirmed gone. Never sweep web rows by absence.
- Follow iOS `CommunityRoutePayload` (655b33a). Check 64 MiB and 500,000
  input points before cleaning. Carry pauses across rejected points, check
  heights and times, despike within runs and require two usable points.
  Measure the whole line. Fit the public copy by `HikeLinkDocument.fitted`
  and `HikeLinkLine.thinned` from the original cleaned route each try.
  Reserve every run's endpoints, lone fixes and turn-back anchors. Stride
  the rest, preserving breaks and aligned heights and times. Stop at the
  anchor floor and refuse if retaining all runs is impossible. Validate
  the encoded share through the site's reader (150,000 points, 512 KiB)
  before publication. Test a 500,000-point recording, short runs, a
  turn-back and an over-budget anchor set offline.
- Decode every approved image and finish **both** sizes before visibility.
  Readers never write variants. Stage create-only under a fresh random
  lowercase hex generation absent from the permanent `generations` ledger.
  Every R2 key is `<generation>/<slot>` with server-chosen relative slots
  for the route, originals and variants. Reject absolute paths, traversal
  and keys outside that prefix on write, read and removal. Never clean a
  conflicting prefix as failed staging. The ledger spans both publication
  types and survives takedowns and acknowledgments.
- Compare the prior generation and both revisions on renewal or swap.
  Use `UPDATE … RETURNING id` and check for exactly the requested ID.
  An empty result lost the race. Never count D1 `meta.changes`, which
  includes triggers, or use REPLACE. The generation allocation, manifest
  swap and old generation's `removals` entry commit together.
  Delete only the queued generation, including variants. Retry until gone,
  then acknowledge by its never-reused queue ID. Sweep failed staging
  prefixes after writers finish. If a create loses its reply, retain the
  reservation until a minute after the five-minute pass deadline. Alert on delays and test the deadline
  under load and upstream failure before enabling copies.
- Each drain runs six generation slots, alternating old retries and
  recent removals. Claim each receipt in D1 for eleven seconds to cover a
  ten-second slot plus clock rounding. A concurrent claim counts as pending.
  A late success can acknowledge only its original claim on the same
  receipt and generation, even during a successor’s quarantine write.
  Release failures only against the original claim. At twelve unsettled jobs
  leave the rest queued. Purge independently of file erasure and check up
  to two object owners at a time. Record a successful purge on that receipt
  immediately. Quarantine ownership conflicts before awaiting other replies.
  On a transport error continue through the remaining keys. `Files.list`
  returns keys in ascending order strictly after its optional key. Before
  dispatching each owned pair, save its last key on the active claim. On
  retry, start after that key so a stalled pair cannot strand later files.
  Wrap to the beginning and require an empty unfiltered listing before
  acknowledging. The cursor never proves deletion.
  Bound transport lifetimes and overlapping invocations separately.
- Cache only immutable bytes under generation keys. Check current D1
  visibility and generation for every hit and again before serving a fill.
  Purge on change. Bound even a delayed fill to the earlier of lease
  expiry and 60 seconds from original validation. No stale serving or
  downstream caching. Web takedowns must reach the edge within one minute.
  In offline Worker tests pause resizing before commit and cache filling
  before return, take down and drain, then resume. Assert no resurrection,
  residual files or readable stale bytes. Also simulate an omitted page
  result, an unchanged listing with changed pins and a missing asset.

#### Mirror rehearsal and release checks

`src/community/mirror/schedule.ts` exports `dryRun` and `scheduled`.
Exercise them with `npx vitest run src/community`. The dry run verifies
assets too, but never stages a file or writes a row. Its results list
public IDs by action for each type. Any failed item or incomplete scan
blocks acceptance. Keep reports private and log only aggregate counts.

- Check every known public ID for removal before opening submissions.
  Use exact REST batches of at most 200, starting with parents of
  orphaned web sets. Check all response names before applying any
  deletion. Retry uncertain outcomes on the next pass. Rotate unfinished
  batches across passes. Drain confirmed removals before asset work.
- Reserve the first tenth of the remaining pass for hike deletion checks
  and the next tenth for contributions. Refresh the earliest leases first
  in each type, then try restoring orphan parents in the hike phase.
  On renewal verify unchanged originals against fresh size and checksum
  proof from the asset host. Re-read pin data in order. Missing proof
  fails closed. Each discovery query can advance 20 pages per pass.
  Persist its private continuation marker and position in a partial page.
  A resumed scan counts as incomplete. The read-only rehearsal always
  starts from the beginning.
- A late invocation shortens every phase proportionally. Lease expiry,
  the write cutoff and cleanup stay anchored to the scheduled tick.
  In an approved development run measure delays, the full backlog of
  exact checks after an outage, database mutations, file deletion and
  global purge together. Prove the deadline at peak load, bound individual
  operations well below the shortest phase and verify the host supplies
  trustworthy proof. Partition the work before launch if capacity falls
  short. With ten-minute leases and a minute for sweep scheduling, allow
  at most four minutes for cleanup including retries. Exercise simultaneous
  expiry of 420 one-photo hikes with three-second purges and 120 full hikes
  with 100 ms conditional deletions. These are synthetic workloads, not
  admission limits. Keep copies disabled until peak queue debt including
  staging, scheduler delays and storage outages fits the deadline. Lease
  expiry denies reads but cannot guarantee physical erasure during an
  unbounded outage. Unverified leases can expire. An unavailable source can delay
  confirmation of orphan removal.
- Trim creator IDs using the iOS whitespace rules before deriving blocking
  IDs. Use CloudKit creation time when older records lack a publication
  timestamp. Keep missing hike and photo days null in D1 and in the
  listing and photo APIs. Only share v1 requires the placeholder
  `0001-01-01`. A community client must use the listing's nullable
  `hikeDate` and omit the date when null. Never format the placeholder.
  Only when the count is absent take it from the approved submission.
- `route_key` names `route.json`, UTF-8 share v1. Use the UTC day of
  CloudKit timestamps and the full measured distance. Community does
  not supply recording provenance or a tint. Use false and a fixed
  green. The optional outline is JSON, up to 128 objects with
  `latitude` and `longitude`.
- `photos` is JSON in asset order. Each entry has `coordinate` (the same
  pair or null), `original`, `small` and `large`. Each image has a full
  `key` and the stored JPEG's SHA-256 `digest` in lowercase hex. Slots
  are `<index>-<size>.jpg` for 1600, 320 and 1280 respectively. Fit within
  that square without enlargement. Re-encode even the largest size
  without metadata. Accept the app's single JPEG up to 1600 pixels per
  side. Cap inputs and outputs at 16 MiB per photo and the optional
  pin asset at 64 KiB. Legacy absent pins give null coordinates. Discard
  capture times and place IDs.
- The publication fingerprint covers both revisions and stable asset
  descriptors, excluding URLs. Use SHA-256 for it and a separately keyed
  derivation for blocking IDs. All writers must honor reservations.
- For each reservation, `generation()` and `ownerNonce()` each draw 16
  independent cryptographically random bytes encoded as lowercase hex.
  Keep the nonce private, out of URLs, manifests and logs. Record it in
  `mirror_stage` before dispatch. Publication or abandonment transfers it
  to `mirror_owners` in the same transaction, until removal is acknowledged.
  `Files.create` writes bytes and immutable owner metadata together only if
  the key is absent. A definitive collision quarantines the generation.
- Even if the writer dies before reporting a collision, `Files.eraseOwned`
  must atomically match that nonce and delete each object, including late
  writes. Absence succeeds. Missing or different metadata returns false
  and quarantines the generation for investigation. Transport errors reject
  for retry. Reserve bulk `erase` for confirmed publications outside this
  protocol. Before enabling copies, prove conditional deletion or exclusive
  serialization across all writers. A separate read and unguarded delete
  leaves a race.
- Before enabling anything, verify the CloudKit query indexes, exact
  lookup errors, asset host allowlist, streaming caps and checksum
  verification against synthetic development records with explicit
  approval. Require finite request deadlines and a bound below one
  minute on in-flight object writes. Confirm primary D1 reads, R2
  preconditions, image decoding limits and global purge. Exercise
  `sweep` independently each minute, alert on skipped passes, errors
  or a growing removal queue, and test the worst-case route and backlog
  against memory, subrequest and time limits. The in-memory tests
  establish no Worker capacity guarantee.
- In the approved development environment, compare both types by distinct
  public name and ordered file counts, repeat, then delete a listing and
  verify the deadline across D1, private files and warmed edge locations
  under load and interrupted access. After separate production approval,
  reconcile the first real pass against CloudKit before opening reads.
  No schedule, credentials, real data or deployment are part of rehearsal.

### Moderated web uploads

Only the web submits here. Android browses and iOS keeps submitting to
CloudKit. Require Turnstile and network limits for web intake. A local
author credential proves continuity across uploads for blocking. Replacing
it starts a new identity. A separate random bearer key per upload controls
status and withdrawal. Derive the upload ID from that key as for Android
links, in a distinct namespace. Never store the bearer key on the server.

1. `PUT uploads/{id}` reserves the immutable manifest. Show the hiker the
   exact credit, chosen notes and photos first. Check sizes, line, selected
   pins and the app's 36-photo limit. Verify the key on every operation.
   An identical retry returns missing slots and a changed manifest gets 409.
2. `PUT uploads/{id}/parts/{slot}` writes only a declared, digest-checked
   part, create-only. Match input to the declared route digest or photo
   `rawDigest`. Decode and strip image metadata before storage. Write the
   raw and sanitized digests as immutable R2 metadata with the sanitized
   part. Bind both in `receipts` by upload and slot. Resume from that
   metadata after a crash, verifying stored bytes. Review and publish
   against the stored digest only. After 24 hours close unqueued IDs
   with an expire decision, erase reservations, receipts and email and
   retry prefix deletion until empty, including late parts.
   `POST uploads/{id}/finish` validates the complete set and inserts one
   notice. Retries return its state. `GET uploads/{id}` reports missing
   slots or not shared, waiting or published, never a reason for refusal.
   `DELETE uploads/{id}` withdraws, including a live publication. Intake
   calls a private withdrawal-only entry point on the review Worker. It
   verifies the upload key again and can remove only that web submission.
   This entry point has no public route or permission to publish.
3. The reviewer host verifies the Access token, issuer, audience, expiry and reviewer
   authorization on **every** request. Claim a notice with a conditional
   update where unclaimed and check the returned submission ID. Only the winner can
   record the decision. A reviewer can correct the title and select photo
   slots, never change the line or notes. Recheck the reviewed digests.
4. Serialize publish and withdrawal per ID. Copy only approved files, then
   commit the published manifest in one D1 batch. Recover an interrupted
   publish by its stable ID before releasing a claim. Never acknowledge a
   withdrawal while a publish can still land. Record the decision, discard
   waiting files, submission and optional reply email, and keep the closed
   ID against replay. Decline and withdrawal also erase waiting content.
   A live takedown uses the same removal path as the mirror.

#### Upload rehearsal

Run `node scripts/upload-rehearsal.ts` at `http://127.0.0.1:4372/` in a
disposable browser profile with synthetic JPEGs only. Stop with Ctrl-C.
The script serves an allowlist of local assets, a sample library and the
intake handler. It has no provider credentials, email delivery, publication
binding or production route. Its SQLite database and files disappear on
exit. Only random credentials persist in the test origin's local storage.
Use `npx vitest run src/community/intake` and
`npx playwright test e2e/upload.e2e.ts` for the offline cases.

- The staged form offers a sample hike and a photo contribution. Only
  the chosen line, places and selected details go into the preview.
  Leaving notes off excludes place notes too. Browser canvas re-encodes
  selected JPEGs. Server decoding and metadata removal remain mandatory.
  After a reload, choose the same details, files and positions to resume.
  A changed encoding or selection requires withdrawal and a fresh upload.
  The device keeps one active bearer per selection. Losing the keys
  loses control. Replacing the author credential evades a local block,
  so it cannot replace network limits or human review.
- Both credentials are independent 32-byte random values in lowercase
  hex. Send the upload bearer in Authorization. Send `Upload-Author`
  and a fresh `Upload-Challenge` only with the manifest. The server
  derives the stable public blocking ID with a dedicated HMAC-SHA256 key.
  The local stand-in generates it per process, consumes each rehearsal
  challenge once and permits 120 requests per network per minute.
- Intake validates Content-Length and actual bytes. The 64 KiB JSON
  manifest in `intake/manifest.ts` commits to SHA-256 digests of the
  chosen input parts. Waiting keys are `<upload ID>/<decimal slot>`.
  Slot −1 takes CommunityRoutePayload JSON and stores the mirror's fitted
  share v1. A photo slot holds only the decoded, re-encoded JPEG. Review
  calls `verified` with the receipt's stored digest. An object without
  a receipt is recoverable only when its immutable metadata agrees with
  both the manifest and the stored bytes.
- `Intake.withdraw` is the only private review call. Its promise must
  reject on uncertainty. The stand-in can close a pending or unseen ID
  and refuses a live withdrawal. Review must record publication and all
  removals, including cascades, in WAITING for status. A terminal ID
  remains closed. Run `sweepWaiting` every minute. A deletion queues a
  prefix drain in the same transaction. Drain immediately and again
  after the last possible write, retrying failures until empty.
- Before any approved integration, bind challenge verification to
  the expected Turnstile host and action, use an edge-trusted network
  identity, protect the stable blocking secret and test the private
  review call. Require primary reads, bounded clocks, object creates
  completing within a minute including ambiguous failures, and atomic
  create-only metadata. Measure the largest route and all 36 images
  against memory, SQL, time and subrequest budgets. Alert on missed
  cleanup and failed drains. The rehearsal establishes no live capacity.

#### Private review rehearsal

Run `node scripts/review-rehearsal.ts` at `http://127.0.0.1:4374/`.
It starts with two synthetic submissions, including a hike with 36
photos. Every visitor on loopback receives a locally signed assertion.
The process holds both databases, all files and its signing key in
memory. Never expose it or connect it to any real data. The north-up
sketch plots route ends, numbered places and photo positions. For a
contribution it can also show the live parent’s start. It uses no tiles.
The browser suite uses a second intercepted origin on port 4375. Its
public test page has only a published reader and exercises search,
detail and a cached photo through publication and takedown. Run `npx vitest run src/community` and the offline
`e2e/review.e2e.ts` suite for the Worker and keyboard flows.

- Only the review host calls `review/worker.ts`. Check Access before
  routing, including scripts, stylesheets and every full-size photo.
  Match the exact configured origin on POST and require the expected
  form fields. Keep this origin separate, without service workers or
  caches. Disable request logging, traces and analytics.
- The verifier uses Web Crypto with RS256 and the configured HTTPS
  team issuer’s `/cdn-cgi/access/certs`. An approved adapter must
  supply its current and previous signing keys over authenticated HTTPS
  with no redirects. Require the exact application audience, an app
  token within its time bounds and a reviewer subject on the private
  allowlist. Verify real claim and key shapes, rotation, revocation,
  identity policy and denial on provider failure in an approved test
  environment. No provider adapter or live keys are included.
- Filter the queue, detail and each photo through the authoritative
  PUBLISHED decision journal before and after reads. The browser enables
  Publish only once every photo decodes. Verify all receipts sequentially
  before claiming, even for excluded photos. Intake reserves room for an
  escaped replacement title in share v1. Reject a correction that cannot
  fit an older upload before claiming it. After claiming,
  recheck each chosen part, stage under the shared generation fence
  and commit only within five minutes of the claim. A new owner waits
  six minutes. Require primary reads and clock skew well under one
  minute across both databases and writers. The public ID uses the
  fresh generation and hides the upload ID.
- PUBLISHED records a content-free `web_events` entry in the manifest
  transaction. Decline, removal and private withdrawal serialize there
  too. Each removal closes the web children and queues file deletion.
  A confirmed mirror deletion records any affected web sets for review
  to reconcile. The mirror has no access to WAITING.
- Run `review/decisions.ts`’s `recover(env, true)` every minute and
  `recover(env)` after each decision. The public cleanup and the private
  cleanup run independently, with a pending alert after 30 seconds.
  Cleanup releases a stalled slot after ten seconds. Keep dispatched
  operations alive to acknowledge confirmed removals even after the slot
  moves on. Bound each call at the adapter too. Copy pending events into WAITING
  before clearing their pending flag. Inserting a decision erases the
  submission and queues cleanup. A delayed or failed copy can leave
  sender status behind the reader until recovery. Monitor pending
  events, missed sweeps, stuck claims and failed drains. A committed
  decision with pending cleanup shows a warning. The local operator
  receives a content-free alert and the next sweep retries. Test a lost
  commit response, concurrent owners, late writes and warmed caches
  under load. Verify publication and takedown globally within a minute
  before enabling review. The loopback timings establish no live SLA.

## Sharing from Android

- **The document is the same one**, "openhikes.share" version 1, and the
  header of `src/lib/hikes/share-document.ts` says how it is sent. The viewer
  never learns which app a hike came from.
- **A link's key stands in for the account Android does not have.** The phone
  makes it, the link id is its hash, and the Worker keeps neither the key nor
  anything about the sender (`src/worker/link-key.ts` has the argument).
- **A stop is final** (`src/worker/link-store.ts`): it leaves an empty object
  under the id, which no save fills again.
- **What a network may write in a minute is bounded** by the rate limit in
  `wrangler.jsonc`, and each write by what the viewer would show
  (`src/worker/link-writer.ts`).
- **The owner takes a link down** by emptying it, as a stop does, so that its
  sender's app cannot save it again:
  `npx wrangler r2 object put openhikes-links/<id> --remote --file /dev/null`.
  The edge lets it go within five minutes, as it does a stopped one.
- **No suite writes to the live bucket.** The Worker's suites use
  `MemoryBucket`, and `npm run dev:worker` keeps a bucket of its own under
  `.wrangler/`.

## The iOS app

- **A shared hike crosses as a document**, "openhikes.share" version 1, in a
  `HikeLink` record of the app's public CloudKit database. The header of
  `src/lib/hikes/share-document.ts` is its specification: the record, its
  grants and its missing indexes, the link id, and every key of the
  document. This repository owns it, and the golden documents are its
  examples.
- **The figures are the app's.** A document carries what the app worked out
  from the whole route, so a hike adds up the same on both.
- **Steepness is measured here, by the app's rule.** A document carries no
  colors, and the app stores none either: it measures a line's steepness from
  its heights each time it draws it, as `route-steepness.ts` does here.
- **Surfaces and difficulty are measured here, by the app's rules.** A
  document carries neither, so the page measures them as the app does, from
  the same archive in the same walk (see _The trail graph_). The app measures
  its own line and keeps what it found, so the two can differ: where the
  archive has been rebuilt since, where the app fell back on Overpass or went
  on without a region it could not read, and where the document's line is
  not the app's, rounded and perhaps thinned to fit (`share-document.ts`).
- **A link is never edited in place.** A changed hike gets a new link, and
  Stop Sharing deletes the record. The Worker keeps a hike at the edge for
  five minutes (`hike-reader.ts`), so a stopped link is gone within that.
- **The page never talks to Apple.** The Worker looks a record up with the
  container's API token, a Worker secret, and the recipient's browser asks
  only openhikes.app and tiles.openhikes.app.
- **A hike leaves as GPX** for whoever wants it, in the shape the app's own
  export writes, without times: the document has no time of day. An edit of
  a GPX file leaves with the times the file had, as the app's export keeps
  a recording's.

## Settled decisions

- **MapLibre GL JS draws the map, from the owner's tile server alone.** The
  map is the iOS app's own, and the browser fetches no third party's tiles,
  fonts or icons.
- **OpenStreetMap's trails and the heights come from the same server
  alone**, from the routing and elevation archives the app reads, by the
  app's rules. The app falls back on Overpass or Apple Maps; the page has no
  fallback, shows nothing of what the server could not answer, and draws a
  leg it could not route straight.
- **Hikes shared from iOS come from CloudKit's public database**, where the
  app saves them, read by the Worker and never by the page. The app needs no
  server of ours to share, an Apple Account is what may write, and the token
  stays off the page.
- **Hikes shared from Android are kept in a private R2 bucket**, written by
  the Worker for whoever holds the link's key. Android has no account that
  could write to CloudKit, and asks a hiker for none. R2 rather than KV,
  because a stop has to hold everywhere at once, and rather than a database,
  because a link is one document looked up by its name.
- **No CSS framework and no component kit.** The design system is one token
  file and a handful of components, which is less to own than either
  dependency.
- **A single-page app.** The Worker writes a link's title and preview tags
  into the page it serves, because a messenger fetching a link runs no
  script, and renders nothing else.
- **Cloudflare serves it: static assets, and a Worker in front of the paths
  that need one**, which writes Android’s links and anonymous weather and Wikimedia budgets. The domain is
  registered there, and the tile server already runs there.
- **npm.** It ships with Node, so there is nothing to install first.
- **A shared hike stays available until its sender stops sharing it.** There
  is no account, library or persistent browser storage for edits. The address
  holds the stops and lines of a drawing or the current edit of a shared hike
  in a fragment the server never sees. Undo and Redo keep earlier versions
  in page memory only. Reloading or closing the page discards this history
  and any GPX file being edited. The page never uploads the file or changes
  the shared hike. An edit leaves as a GPX file.

## Library proposal for Android and web

**Blocked on [the two-client Drive test](scripts/drive/README.md) and agreement
with [Android #104](https://github.com/ZsomborRajki/OpenHikesAndroid/issues/104).**
Keep the probe in scripts alone. Never ship it, add a Google origin to the
page or change the current storage promise for the experiment. A real pass
would establish visibility only. Keep this draft off production.

The draft opens My Hikes at `/hikes`. Both lists share `ListHeader`. The
layout holds the last Trails visit and one `LibraryList` for the page’s
lifetime. Only the open list watches the library, and Trails opens its own
search reader only when asked. My Hikes filters summaries entirely in
memory. Keep private text, selections and launcher IDs out of addresses and
history state. Only the list of origin travels with a planner or personal
detail so its Back button can return through browser history.

Version three assigns random browser addresses independent of
storage keys, includes notes and place names in summaries, and keeps the
original line in the detail through edits. Delete and Undo each commit the
whole selection in one transaction. Undo lives only in the open page.
Version four allows optional OpenStreetMap facts on trail sources. Earlier
records need no rewrite. Keep the public sharing format unchanged. A direct
copy uses the immutable link or relation ID. An edited copy, a drawing or a
file track has a deterministic local key for the snapshot, so simultaneous
creates contend in the existing revision check. The address stays random.

The browser draft stores each hike in a summary and a detail record at
one revision. The list reads summaries and checks only keys in the detail
store. Hikes predating chart surface stretches keep their measured totals and
show no surface under the pointer until the trail is measured again.
An edit or deletion compares the revision in the same transaction
that changes both records. Treat these revisions as local concurrency
checks only. Never send them as Drive clocks. The schema contains no
withdrawal keys. Adding them needs a separate private store and a migration
that preserves pending withdrawals independently of the visible hike.
See [the Safari retention check](e2e/library.md).

The following is proposed behavior for review before integration.
Require Android fixes and passing
[release regressions](scripts/drive/README.md#release-blockers) for
place loss, link withdrawal and explicit restore before enabling sync.

- A local library (IndexedDB on web) works offline without signing in.
  Clearing site data or browser eviction loses that local copy. Sharing by
  link also needs no sign-in. Optional Google backup starts off. Enabling
  it would contact Google directly for portable hikes, walks and places.
  Photos, drafts, journals and offline archives stay local. No OpenHikes
  library server. iCloud remains separate. Cross-device Stop Sharing needs
  backup of private withdrawal keys. Android's draft format 1 has no such
  field. Keep keys out of public documents and agree on a private format
  before promising recovery.
- Deleting a hike must stop its links, whether the deletion started here
  or arrived through sync. Keep the keys for pending withdrawals until
  the server confirms the links have stopped. Never report success while
  a key is missing or a retry is pending. Restoring a hike never reopens a
  stopped link. Before sync ships, agree with Android on key recovery and
  how to retry withdrawals across devices after a deletion.
- Follow the Android draft's `DriveHike` and `DriveHikeCodec`. Each finished
  hike revision is an immutable gzip JSON file named
  `openhikes-hike-v1-<id>` in appDataFolder. Group by hike ID within one
  account. Keep per-account checkpoints. A writer increments its own
  counter only for an actual change. Changed parts get the sum of the
  resulting counters as their order and the SHA-256 digest of their
  Android archive representation. Unchanged parts keep their stamps.
- Discard a version only when another clock covers all its counters and
  advances at least one. Merge the remaining clocks by maximum per writer.
  For concurrent live edits, choose trail, custom name, style and
  `autoFollowEnabled` separately by greatest order, breaking ties by
  greatest digest. Auto-follow defaults to on. A rename and a style
  change both survive. In the synthetic tie “Hill” wins over “Day one”.
  Preview conflicts and keep a recoverable local copy before replacement.
- Track each displayed place in `version.places` by its value digest
  (the archive of an otherwise empty hike with the place’s ID and that
  one place). Keep the previous mark for an unchanged digest, including
  hidden alternatives. A new value gets the writer and its new tick.
  In a merge consider all writes from the remaining live revisions,
  including hidden alternatives. Drop a write only if a live revision’s
  clock covers that tick but lacks that exact digest, writer and tick.
  A concurrent deletion of the whole hike contributes only its clock.
- Combine surviving writes of the same value. Per place ID show the
  greatest digest. Record its first writer in lexical order and tick,
  the remaining writers and ticks in `others`, and the other values
  with their writes in descending digest order in `alternatives`.
  In the live place examples this preserves an unseen edit when a device
  removes the displayed value based on its earlier copy. Compacting a
  whole-hike tombstone with a live revision can instead lose a place,
  even with the same final clock as a direct merge. Editing or
  removing the place after seeing the merge replaces or removes all
  observed alternatives. Use the winning PLACES stamp only to order
  the surviving IDs, appending missing IDs in lexical order.
- Union walks by ID, sorted by start time then ID. Keep the winning
  trail's own updated recording with its line. Any other differing walks
  with the same ID block that hike. Recompute merged digests with the
  maximum live order per part. Publish the result and checkpoint it before
  retiring only observed superseded files. Never infer history from time
  of day, file order or an absent row.
- Only an explicit deletion of a previously synced hike creates a tombstone
  (`hike: null`, no parts or place marks). It suppresses ancestors.
  Concurrent deletions coalesce. A concurrent live edit survives and
  includes the deletion in its merged clock. A later deletion covering
  that merge wins. Replaying a stale backup cannot undo it. Explicit
  restore is a fresh edit based on the tombstone. Preview imports
  without checkpoints as new items.
- Signing out pauses sync and leaves both copies intact. Deleting hidden
  app data in Drive can remove the backup. Local copies stay on the device.
  An empty, missing or unreadable folder, invalid record, partial listing or revoked grant
  never means deletion. Preserve local hikes. The Android draft can
  republish a local copy after remote loss. For web, pause and confirm
  the account and a merge or reseed before writing after disconnection.
  This safeguard still needs agreement with Android.

## Documentation

| File                | What it owns                                                  |
| ------------------- | ------------------------------------------------------------- |
| `AGENTS.md`         | Commands, architecture, conventions, settled decisions        |
| `README.md`         | What the site is and how to run it. No engineering rationale. |
| `.dev.vars.example` | The Worker's settings, and where a CloudKit token comes from  |
| A file's header     | Why that module is designed the way it is                     |
| The documents       | The privacy policy, terms and support of both apps            |

Open work is a GitHub issue, never a checked-in list.
