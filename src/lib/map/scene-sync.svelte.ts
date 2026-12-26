import type { Bounds } from '#lib/general/geodesy.ts';
import type { MapContent } from './map-content.ts';
import type { MapScene } from './map-scene.svelte.ts';
import type { Insets, MapSurface } from './map-surface.ts';

/**
 * Keeps `surface` showing what `scene` describes, until the returned function
 * is called.
 *
 * Separate effects, so each kind of change reaches the engine alone: a scrub
 * moves the dot and redraws no line, and a panel that changes size moves the
 * insets and nothing else.
 */
export function syncScene(scene: MapScene, surface: MapSurface, insets: () => Insets): () => void {
	let drawn: MapContent['lines'] | undefined;
	const positionCamera = cameraFor(scene, surface);
	return $effect.root(() => {
		$effect(() => surface.setStyle?.(scene.style, scene.raised));

		// Apply insets before taking the first frame.
		$effect(() => {
			surface.setInsets(insets());
		});

		$effect(() => {
			const { lines, markers, interaction } = scene.content;
			surface.setInteraction(interaction);
			if (lines !== drawn) {
				surface.setLines(lines);
				drawn = lines;
			}
			surface.setMarkers(markers, scene.content.dragOrigin);
			positionCamera(scene.content);
		});

		$effect(() => {
			surface.setHighlight(scene.highlight);
		});

		// Subscribe after the opening frame, so the first area is already inside the panel.
		$effect(() =>
			surface.observeArea((area) => {
				scene.settled(area);
			})
		);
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

function cameraFor(scene: MapScene, surface: MapSurface) {
	let framed: Bounds | null = null;
	const views = new WeakMap<object, () => void>();
	let showing: object | undefined;
	let focused: MapContent['focus'];
	function showFrame(
		frame: Bounds | null,
		view: object | undefined,
		position: MapContent['position']
	) {
		if (showing && showing !== view) views.set(showing, surface.saveView());
		const saved = view && view !== showing ? views.get(view) : undefined;
		if (saved) saved();
		else if (position && view !== showing) surface.moveTo(position);
		else if (frame !== null && ((view && view !== showing) || !isSameBounds(frame, framed)))
			surface.frame(frame);
		showing = view;
		framed = frame;
	}
	let restore: (() => void) | undefined;
	let previewed: Bounds | null = null;

	function positionCamera(content: MapContent) {
		const stretch = scene.stretch?.bounds;
		const preview = content.preview ? (stretch ?? content.preview) : null;
		if (preview) {
			restore ??= surface.saveView();
			if (!isSameBounds(preview, previewed)) surface.frame(preview);
		} else {
			restore?.();
			restore = undefined;
			showFrame(stretch ?? content.frame, content.view, content.position);
		}
		previewed = preview ?? null;
		const focus = content.focus;
		if (focus && focus !== focused) surface.frame(focus);
		focused = focus;
	}

	return positionCamera;
}
