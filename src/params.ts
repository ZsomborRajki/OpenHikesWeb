// The shapes a route's parameters may take. A path that is no link id is
// never sent to the Worker as one: it falls through to the not-found page.

import { publicSegment } from '#lib/trails/published/publication.ts';
import { defineParams } from '@sveltejs/kit/params';
import { isLinkId } from '#lib/hikes/share-document.ts';

export const params = defineParams({
	published: (param) => (publicSegment.test(param) ? param : undefined),
	link: (param) => (isLinkId(param) ? param : undefined)
});
