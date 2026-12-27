import { MAP_ENGINE } from '$app/env/public';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ url }) => {
	if (MAP_ENGINE !== 'sketch' || url.hostname !== 'localhost') error(404);
};
