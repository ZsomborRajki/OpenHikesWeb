import { kept } from '#lib/library/adapters/map-store.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';

export function mapResource(url: URL) {
	if (url.origin !== TILE_SERVER) return false;
	return /^\/(?:manifest\.json|[a-z0-9-]{1,64}\/\d+\/\d+\/\d+\.(?:mvt|bin))$/.test(url.pathname);
}
export async function answerMap(request: Request, path: string) {
	try {
		const response = await fetch(request);
		if (response.ok || response.status < 500) return response;
	} catch {
		request.signal.throwIfAborted();
	}
	const file = await kept(indexedDB, path);
	// Only a 404 tells MapLibre to overzoom a retained parent. A network
	// error ends its search when another hike used a deeper archive.
	if (file === undefined) {
		if (/^[a-z0-9-]+\/[1-9]\d*\/\d+\/\d+\.mvt$/.test(path))
			return new Response(null, { status: 404 });
		return Response.error();
	}
	if (typeof file === 'string')
		return new Response(file, { headers: { 'content-type': 'application/json' } });
	return file.byteLength ? new Response(file) : new Response(null, { status: 204 });
}
