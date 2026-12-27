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
		// Declared first, so the first frame is taken inside the insets.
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

// A new visit inherits the most recent pan. Back restores the exact pan
// for that visit, even when two history entries show the same place.
function savedCameras(surface: MapSurface) {
	type Camera = () => void;
	const latest = new WeakMap<object, Camera>();
	const visits = new WeakMap<object, WeakMap<object, Camera>>();
	function remember(view: object, visit: object | undefined) {
		const save = surface.saveView();
		latest.set(view, save);
		if (!visit) return;
		const cameras = visits.get(visit) ?? new WeakMap<object, Camera>();
		cameras.set(view, save);
		visits.set(visit, cameras);
	}
	let previousView: object | undefined;
	let previousVisit: object | undefined;
	return ({ view, visit }: MapContent) => {
		const changed = previousView !== view || previousVisit !== visit;
		if (changed && previousView) remember(previousView, previousVisit);
		previousView = view;
		previousVisit = visit;
		if (!changed || !view) return { changed };
		const saved = visit && visits.get(visit)?.get(view);
		return { changed, saved: saved ?? latest.get(view) };
	};
}

function cameraFor(scene: MapScene, surface: MapSurface) {
	let framed: Bounds | null = null;
	const camera = savedCameras(surface);
	let focused: MapContent['focus'];
	let viewPositioned = false;
	function showFrame(frame: Bounds | null, content: MapContent) {
		const { changed, saved } = camera(content);
		if (changed) viewPositioned = false;
		if (saved) {
			saved();
			viewPositioned = true;
		} else if (content.position && changed) {
			surface.moveTo(content.position);
			viewPositioned = true;
		} else if (frame !== null && (content.view ? !viewPositioned : !isSameBounds(frame, framed))) {
			surface.frame(frame);
			viewPositioned = true;
		}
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
			showFrame(stretch ?? content.frame, content);
		}
		previewed = preview ?? null;
		const focus = content.focus;
		if (focus && focus !== focused) surface.frame(focus);
		focused = focus;
	}

	return positionCamera;
}
