import { library } from './worker-store.ts';
import type { LibraryHike } from '#lib/library/hike-library.ts';

const route: LibraryHike['route'][number][] = [];
self.onmessage = ({
	data
}: MessageEvent<{ points: LibraryHike['route'] } | { hike: Omit<LibraryHike, 'route'> }>) => {
	if ('points' in data) route.push(...data.points);
	else void library.save({ ...data.hike, route }, null).then((result) => self.postMessage(result));
};
