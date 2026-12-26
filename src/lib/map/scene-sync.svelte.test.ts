// @vitest-environment jsdom
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import { EMPTY_MAP_CONTENT, type MapContent } from './map-content.ts';
import type { MapStyle } from './map-style.ts';
import { MapScene } from './map-scene.svelte.ts';
import {
	NO_INSETS,
	NO_INTERACTION,
	type Insets,
	type MapInteraction,
	type MapArea,
	type MapLine,
	type MapMarker,
	type MapSurface
} from './map-surface.ts';
import { syncScene } from './scene-sync.svelte.ts';

/** A map that draws nothing and writes down everything it is told. */
class RecordingSurface implements MapSurface {
	readonly calls: string[] = [];
	lines: readonly MapLine[] = [];
	markers: readonly MapMarker[] = [];
	highlight: Coordinate | null = null;
	insets: Insets | null = null;
	interaction: MapInteraction | null = null;
	readonly framed: Bounds[] = [];

	setStyle(style: MapStyle, raised: boolean) {
		this.calls.push('style-' + style + (raised ? '-3D' : ''));
	}

	saveView(): () => void {
		this.calls.push('save');
		return () => {
			this.calls.push('restore');
		};
	}
	moveTo(): void {
		this.calls.push('moveTo');
	}
	zoomBy(): void {
		this.calls.push('zoomBy');
	}

	report?: (area: MapArea | undefined) => void;
	observeArea(report: (area: MapArea | undefined) => void): () => void {
		this.report = report;
		return () => {
			delete this.report;
		};
	}
	observeCamera(): () => void {
		this.calls.push('observeCamera');
		return () => undefined;
	}

	setLines(lines: readonly MapLine[]): void {
		this.calls.push('setLines');
		this.lines = lines;
	}

	setMarkers(markers: readonly MapMarker[]): void {
		this.calls.push('setMarkers');
		this.markers = markers;
	}

	setHighlight(coordinate: Coordinate | null): void {
		this.calls.push('setHighlight');
		this.highlight = coordinate;
	}

	setInsets(insets: Insets): void {
		this.calls.push('setInsets');
		this.insets = insets;
	}

	frame(bounds: Bounds): void {
		this.calls.push('frame');
		this.framed.push(bounds);
	}

	setInteraction(interaction: MapInteraction): void {
		this.calls.push('setInteraction');
		this.interaction = interaction;
	}

	destroy(): void {
		this.calls.push('destroy');
	}
}

const LINE: MapLine = {
	id: 'line',
	pieces: [],
	color: '#1B7F3B',
	role: 'route',
	pattern: 'solid',
	stretches: [],
	pressable: false
};
const MARKER: MapMarker = {
	id: 'pin',
	coordinate: { latitude: 1, longitude: 2 },
	role: 'place',
	label: 'Kühroint',
	symbol: 'shelter',
	glyph: null,
	draggable: false
};
const PRESSES: MapInteraction = {
	onMapPress: () => undefined,
	onLinePress: null,
	onMarkerTake: null,
	onMarkerMove: () => undefined,
	onMarkerStep: null
};
const FRAME: Bounds = { south: 0, west: 0, north: 1, east: 1 };

function contentWith(overrides: Partial<MapContent>): MapContent {
	return { ...EMPTY_MAP_CONTENT, ...overrides };
}

/** A synced scene and surface, with the calls of the first sync already forgotten. */
function synced(insets: () => Insets = () => NO_INSETS): {
	scene: MapScene;
	surface: RecordingSurface;
	stop: () => void;
} {
	const scene = new MapScene();
	const surface = new RecordingSurface();
	const stop = syncScene(scene, surface, insets);
	flushSync();
	surface.calls.length = 0;
	return { scene, surface, stop };
}

describe('syncScene', () => {
	it('moves to a requested photo only once, even as the screen updates', () => {
		const { scene, surface, stop } = synced();
		const focus = { ...FRAME, east: 0.1 };
		flushSync(() => scene.show(contentWith({ frame: FRAME, focus })));
		flushSync(() => scene.show(contentWith({ frame: FRAME, focus, markers: [MARKER] })));
		expect(surface.framed).toEqual([FRAME, focus]);
		flushSync(() => scene.show(contentWith({ frame: FRAME, focus: { ...focus } })));
		expect(surface.framed).toEqual([FRAME, focus, focus]);
		stop();
	});
	it('carries only a changed map style, without disturbing the view or its contents', () => {
		const { scene, surface, stop } = synced();
		flushSync(() => scene.show(contentWith({ frame: FRAME, markers: [MARKER], lines: [LINE] })));
		flushSync(() => scene.highlightAt(MARKER.coordinate));
		surface.calls.length = 0;
		expect(scene.style).toBe('openhikes');
		flushSync(() => scene.setDeviceDark(true));
		flushSync(() => scene.chooseStyle('terrainDark'));
		expect(scene.followsDevice).toBe(true);
		flushSync(() => scene.setDeviceDark(false));
		flushSync(() => scene.chooseStyle('dark'));
		expect(scene.followsDevice).toBe(false);
		flushSync(() => scene.setDeviceDark(true));
		flushSync(() => scene.setDeviceDark(false));
		expect(surface.calls).toEqual([
			'style-dark',
			'style-terrainDark',
			'style-terrain',
			'style-dark'
		]);
		expect(surface.highlight).toEqual(MARKER.coordinate);
		expect(surface.markers).toEqual([MARKER]);
		expect(surface.lines).toEqual([LINE]);
		stop();
	});
	it('keeps 3D through a device change but leaves it behind on plain maps and Carto', () => {
		const { scene, surface, stop } = synced();
		flushSync(() => scene.raise(true));
		expect(scene.raised).toBe(false);
		flushSync(() => scene.chooseStyle('terrain'));
		flushSync(() => scene.raise(true));
		flushSync(() => scene.setDeviceDark(true));
		flushSync(() => scene.chooseStyle('carto'));
		flushSync(() => scene.chooseStyle('terrain'));
		expect(surface.calls).toEqual([
			'style-terrain',
			'style-terrain-3D',
			'style-terrainDark-3D',
			'style-carto',
			'style-terrain'
		]);
		stop();
	});
	it('can hold a paired appearance, follow the device again or stay on Carto', () => {
		const { scene, surface, stop } = synced();
		flushSync(() => scene.followDevice(false));
		flushSync(() => scene.setDeviceDark(true));
		expect(scene.style).toBe('openhikes');
		flushSync(() => scene.followDevice(true));
		expect(scene.style).toBe('dark');
		flushSync(() => scene.chooseStyle('terrain'));
		flushSync(() => scene.followDevice(true));
		expect(scene.style).toBe('terrainDark');
		flushSync(() => scene.chooseStyle('carto'));
		flushSync(() => scene.setDeviceDark(false));
		expect(scene.style).toBe('carto');
		expect(surface.calls).toEqual([
			'style-dark',
			'style-terrain',
			'style-terrainDark',
			'style-carto'
		]);
		stop();
	});
	it('updates pins without redrawing the same lines and draws them once on a new surface', () => {
		const { scene, surface, stop } = synced();
		const base = contentWith({ lines: [LINE] });
		flushSync(() => scene.show(base));
		flushSync(() => scene.show({ ...base, markers: [MARKER] }));
		expect(surface.calls.filter((call) => call === 'setLines')).toHaveLength(1);
		expect(surface.markers).toEqual([MARKER]);
		stop();
		const next = new RecordingSurface();
		const detach = syncScene(scene, next, () => NO_INSETS);
		flushSync();
		expect(next.lines).toBe(base.lines);
		detach();
	});
	it('frames a new view even when its bounds equal the previous search', () => {
		const { scene, surface, stop } = synced();
		flushSync(() => scene.show(contentWith({ frame: FRAME, view: {} })));
		flushSync(() => scene.show(contentWith({ preview: FRAME })));
		const view = {};
		flushSync(() => scene.show(contentWith({ frame: FRAME, view })));
		flushSync(() => scene.show(contentWith({ frame: FRAME, view })));
		expect(surface.framed).toEqual([FRAME, FRAME, FRAME]);
		stop();
	});
	it('saves a named camera and restores it without reframing', () => {
		const { scene, surface, stop } = synced();
		const view = {};
		flushSync(() => scene.show(contentWith({ frame: FRAME, view })));
		flushSync(() => scene.show(contentWith({ frame: { ...FRAME, north: 2 } })));
		flushSync(() => scene.show(contentWith({ frame: FRAME, view })));
		expect(surface.calls.filter((call) => ['save', 'restore', 'frame'].includes(call))).toEqual([
			'frame',
			'save',
			'frame',
			'restore'
		]);
		stop();
	});
	it('tells a new surface where the insets are before anything is framed', () => {
		const scene = new MapScene();
		scene.show(contentWith({ frame: FRAME }));
		const surface = new RecordingSurface();

		syncScene(scene, surface, () => ({ ...NO_INSETS, left: 384 }));
		flushSync();

		expect(surface.insets).toEqual({ top: 0, right: 0, bottom: 0, left: 384 });
		expect(surface.calls.indexOf('setInsets')).toBeLessThan(surface.calls.indexOf('frame'));
	});

	it('carries the content of the scene to the surface', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ lines: [LINE], markers: [MARKER] }));
		flushSync();

		expect(surface.lines).toEqual([LINE]);
		expect(surface.markers).toEqual([MARKER]);
	});

	it('tells the surface what to report, and to whom, before it draws what can be pressed', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ lines: [LINE], interaction: PRESSES }));
		flushSync();

		expect(surface.interaction).toBe(PRESSES);
		expect(surface.calls.indexOf('setInteraction')).toBeLessThan(surface.calls.indexOf('setLines'));
	});

	it('has the surface report nothing once content that reports nothing is shown', () => {
		const { scene, surface } = synced();
		scene.show(contentWith({ interaction: PRESSES }));
		flushSync();

		scene.show(EMPTY_MAP_CONTENT);
		flushSync();

		expect(surface.interaction).toBe(NO_INTERACTION);
	});

	it('frames what the content asks it to', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ frame: FRAME }));
		flushSync();

		expect(surface.framed).toEqual([FRAME]);
	});

	it('leaves the camera alone for content with no frame', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ lines: [LINE] }));
		flushSync();

		expect(surface.framed).toEqual([]);
	});

	it('frames once for content that keeps handing over the same frame', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ frame: FRAME }));
		flushSync();
		scene.show(contentWith({ frame: FRAME, lines: [LINE] }));
		flushSync();

		expect(surface.framed).toHaveLength(1);
	});

	it('keeps the camera where it is for new content with the bounds it framed', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ frame: FRAME }));
		flushSync();
		// A line that changes color: the same hike, the same bounds, a new frame object.
		scene.show(contentWith({ frame: { ...FRAME }, lines: [LINE] }));
		flushSync();

		expect(surface.framed).toEqual([FRAME]);
		expect(surface.lines).toEqual([LINE]);
	});

	it('frames bounds other than those it framed', () => {
		const { scene, surface } = synced();
		const elsewhere = { ...FRAME, north: 2 };

		scene.show(contentWith({ frame: FRAME }));
		flushSync();
		scene.show(contentWith({ frame: elsewhere }));
		flushSync();

		expect(surface.framed).toEqual([FRAME, elsewhere]);
	});

	it('frames again when handed the frame it showed before the last one', () => {
		const { scene, surface } = synced();

		scene.show(contentWith({ frame: FRAME }));
		flushSync();
		scene.show(contentWith({ frame: null }));
		flushSync();
		scene.show(contentWith({ frame: FRAME }));
		flushSync();

		expect(surface.framed).toHaveLength(2);
	});

	it('applies the underlying frame on return when the map mounted during a preview', () => {
		const scene = new MapScene();
		const surface = new RecordingSurface();
		const preview = { ...FRAME, north: 0.1 };
		scene.show(contentWith({ frame: FRAME, preview }));
		const stop = syncScene(scene, surface, () => NO_INSETS);
		flushSync();
		scene.show(contentWith({ frame: FRAME }));
		flushSync();
		expect(surface.framed).toEqual([preview, FRAME]);
		stop();
	});
	it('frames a preview once and returns to the previous camera on closing it', () => {
		const { scene, surface } = synced();
		for (const preview of [FRAME, { ...FRAME }, null]) {
			scene.show(contentWith({ preview }));
			flushSync();
		}
		expect(surface.framed).toEqual([FRAME]);
		expect(surface.calls.filter((call) => call === 'save' || call === 'restore')).toEqual([
			'save',
			'restore'
		]);
	});
	it('hears the uncovered area until the scene is disconnected', () => {
		const { scene, surface, stop } = synced();
		const area = { center: { latitude: 0, longitude: 10 }, bounds: FRAME };
		surface.report?.(area);
		expect(scene.area).toBe(area);
		stop();
		expect(surface.report).toBeUndefined();
	});
	it.each([false, true])(
		'keeps a chart stretch through recoloring and clears it on a new subject (preview %s)',
		(preview) => {
			const { scene, surface } = synced();
			const content = contentWith(preview ? { preview: FRAME } : { frame: FRAME });
			const bounds = { ...FRAME, east: 0.2 };
			flushSync(() => scene.show(content, LINE));
			flushSync(() => scene.selectStretch({ bounds, startMeters: 40, endMeters: 100 }));
			flushSync(() => scene.show({ ...content }, LINE));
			expect(scene.stretch?.bounds).toEqual(bounds);
			flushSync(() => scene.selectStretch());
			expect(surface.framed).toEqual([FRAME, bounds, FRAME]);
			flushSync(() => scene.selectStretch({ bounds, startMeters: 40, endMeters: 100 }));
			flushSync(() => scene.show(EMPTY_MAP_CONTENT));
			expect(scene.stretch).toBeUndefined();
		}
	);
	it('opens an address once and prefers the saved camera on return', () => {
		const { scene, surface } = synced();
		const view = {};
		const position = { center: { latitude: 49, longitude: 8 }, zoom: 12 };
		const list = contentWith({ view, position, frame: null });
		flushSync(() => scene.show(list));
		flushSync(() => scene.show({ ...list }));
		flushSync(() => scene.show(EMPTY_MAP_CONTENT));
		flushSync(() => scene.show(list));
		expect(surface.calls.filter((call) => ['moveTo', 'restore'].includes(call))).toEqual([
			'moveTo',
			'restore'
		]);
	});
	it('moves the highlight without redrawing anything else', () => {
		const { scene, surface } = synced();
		const position = { latitude: 47.7, longitude: 12.8 };

		scene.highlightAt(position);
		flushSync();

		expect(surface.highlight).toBe(position);
		expect(surface.calls).toEqual(['setHighlight']);
	});

	it('takes the highlight away when new content is shown', () => {
		const { scene, surface } = synced();
		scene.highlightAt({ latitude: 47.7, longitude: 12.8 });
		flushSync();

		scene.show(contentWith({ lines: [LINE] }));
		flushSync();

		expect(surface.highlight).toBeNull();
	});

	it('keeps the highlight when the same subject is shown again, as a hike recolored is', () => {
		const { scene, surface } = synced();
		const hike = { name: 'Thumsee Loop' };
		const position = { latitude: 47.7, longitude: 12.8 };
		scene.show(contentWith({ lines: [LINE] }), hike);
		scene.highlightAt(position);
		flushSync();

		scene.show(contentWith({ lines: [{ ...LINE, color: '#FF383C' }] }), hike);
		flushSync();

		expect(surface.lines[0]?.color).toBe('#FF383C');
		expect(surface.highlight).toBe(position);
	});

	it('takes the highlight away when another subject is shown', () => {
		const { scene, surface } = synced();
		scene.show(contentWith({ lines: [LINE] }), { name: 'Thumsee Loop' });
		scene.highlightAt({ latitude: 47.7, longitude: 12.8 });
		flushSync();

		scene.show(contentWith({ lines: [LINE] }), { name: 'Kühroint' });
		flushSync();

		expect(surface.highlight).toBeNull();
	});

	it('moves the insets without redrawing anything else', () => {
		let insets = $state.raw(NO_INSETS);
		const { surface } = synced(() => insets);

		insets = { ...NO_INSETS, bottom: 320 };
		flushSync();

		expect(surface.insets).toEqual({ top: 0, right: 0, bottom: 320, left: 0 });
		expect(surface.calls).toEqual(['setInsets']);
	});

	it('stops following the scene once it is stopped', () => {
		const { scene, surface, stop } = synced();

		stop();
		scene.show(contentWith({ lines: [LINE] }));
		flushSync();

		expect(surface.calls).toEqual([]);
	});
});
