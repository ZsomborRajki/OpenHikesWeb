import { CARTO_SERVER, TILE_SERVER } from './src/lib/tiles/tile-manifest.ts';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import english from './src/lib/general/catalogs/en.json' with { type: 'json' };

/**
 * The golden shared hikes, at /api/hikes/<id>, on `npm run dev`: what the
 * Worker answers in production, so the viewer can be worked on without
 * CloudKit. Open /thumseeWalkFixture0001 or /drawnTrailFixture00001.
 */
function goldenHikes(): Plugin {
	const golden = (name: string) =>
		readFileSync(new URL(`src/lib/hikes/fixtures/${name}.share.json`, import.meta.url), 'utf8');
	const documents: Readonly<Record<string, string>> = {
		thumseeWalkFixture0001: golden('thumsee-walk'),
		drawnTrailFixture00001: golden('drawn-trail')
	};
	return {
		name: 'golden-hikes',
		apply: 'serve',
		configureServer(server) {
			server.middlewares.use('/api/hikes/', (request, response) => {
				const document = documents[(request.url ?? '').replace(/^\//, '')];
				response.statusCode = document === undefined ? 404 : 200;
				response.setHeader('content-type', 'application/json');
				response.end(document ?? '{"problem":"notFound"}');
			});
		}
	};
}

export default defineConfig({
	// Validate a fetched catalog without shipping the English text on every page.
	define: {
		__CATALOG_RETRY__: JSON.stringify({
			languageFailed: english.languageFailed,
			tryAgain: english.tryAgain
		}),
		__CATALOG_SCHEMA__: JSON.stringify(
			Object.fromEntries(
				Object.entries(english).map(([key, value]) => [key, typeof value === 'string'])
			)
		)
	},
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// A single-page app: every route is drawn in the browser, so one
			// page serves them all and the host sends unknown paths to it.
			adapter: adapter({ fallback: 'index.html' }),
			// The page's policy, as a meta tag SvelteKit writes with the hash of
			// its one inline script. The Worker adds what a meta tag cannot say.
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'worker-src': ['self'],
					// MapLibre fetches raster tiles as bytes. Images and scripts stay local.
					'connect-src': ['self', TILE_SERVER, CARTO_SERVER],
					'img-src': ['self', 'data:', 'blob:'],
					// Inline style attributes: the shell's, Svelte's and MapLibre's.
					'style-src': ['self', 'unsafe-inline'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['none']
				}
			}
		}),
		goldenHikes()
	],
	// Svelte's server build never runs an effect. A suite that tests effects
	// asks for `@vitest-environment jsdom`, which compiles for a browser, and
	// this has it resolve the build a browser gets.
	resolve: process.env.VITEST ? { conditions: ['browser'] } : {},
	test: {
		expect: { requireAssertions: true },
		environment: 'node',
		include: ['src/**/*.test.ts', 'scripts/drive/*.test.ts', 'scripts/icloud/*.test.ts'],
		coverage: {
			provider: 'v8',
			include: ['src/lib/**/*.ts', 'src/worker/**/*.ts', 'src/community/mirror/**/*.ts'],
			exclude: [
				'src/lib/**/*.test.ts',
				'src/lib/**/*.contract.ts',
				'src/lib/**/*.fixtures.ts',
				'src/worker/**/*.test.ts',
				'src/worker/**/*.fixtures.ts',
				'src/community/**/*.test.ts',
				'src/community/**/*.fixtures.ts',
				// Ports, plain types and plain values: nothing in them runs.
				'src/lib/general/file-saver.ts',
				'src/lib/hikes/app-store.ts',
				'src/lib/hikes/shared-hike-source.ts',
				'src/lib/map/map-surface.ts',
				'src/lib/tiles/square-source.ts',
				// Wiring and the adapters that need a real browser. The
				// browser tests run these; a stale path here hides nothing,
				// because a file left off the list is measured.
				'src/lib/app/**',
				'src/worker/index.ts',
				'src/lib/general/adapters/browser-file-saver.ts',
				'src/lib/map/adapters/maplibre-map-surface.ts',
				'src/lib/map/adapters/maplibre-icons.ts',
				'src/lib/map/adapters/maplibre-hiking-routes.ts',
				'src/lib/map/adapters/maplibre-pins.ts',
				'src/lib/map/adapters/maplibre-route-layers.ts',
				'src/lib/map/adapters/sketch-map-surface.ts'
			],
			// The floor. Raise it as coverage rises; never lower it to land a change.
			thresholds: { lines: 98, functions: 98, branches: 94, statements: 98 }
		}
	}
});
