import type { Bounds } from '#lib/general/geodesy.ts';
import type { MapScene } from './map-scene.svelte.ts';
import type { Insets, MapSurface } from './map-surface.ts';

/**
 * Keeps `surface` showing what `scene` describes, until the returned function
 * is called.
 *
 * Three effects, so each kind of change reaches the engine alone: a scrub
 * moves the dot and redraws no line, and a panel that changes size moves the
 * insets and nothing else.
 */
export function syncScene(scene: MapScene, surface: MapSurface, insets: () => Insets): () => void {
	let framed: Bounds | null = null;

	return $effect.root(() => {
		// Declared first, so the first frame is taken inside the insets.
		$effect(() => {
			surface.setInsets(insets());
		});

		$effect(() => {
			const { lines, markers, frame, interaction } = scene.content;
			surface.setInteraction(interaction);
			surface.setLines(lines);
			surface.setMarkers(markers);
			if (frame !== null && !isSameBounds(frame, framed)) surface.frame(frame);
			framed = frame;
		});

		$effect(() => {
			surface.setHighlight(scene.highlight);
		});
	});
}

function isSameBounds(bounds: Bounds, other: Bounds | null): boolean {
	return (
		other !== null &&
		bounds.south === other.south &&
		bounds.west === other.west &&
		bounds.north === other.north &&
		bounds.east === other.east
	);
}
