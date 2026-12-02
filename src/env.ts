import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	MAP_ENGINE: {
		public: true,
		// Read when the site is built: a static site has no server to ask later.
		static: true,
		description:
			'Which map draws: "maplibre", the OpenHikes map and the default, or "sketch", which the browser suites build with so that none reaches the tile server.',
		schema: (value) => (value === 'sketch' ? 'sketch' : 'maplibre')
	}
});
