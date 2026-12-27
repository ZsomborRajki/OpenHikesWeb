import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Catalog } from '#lib/general/catalog.ts';
import type { TileArchives } from '#lib/tiles/tile-manifest.ts';
import { MAP_STYLES, type MapStyle } from '../map-style.ts';
import { ELEVATION_LINK, LAND_LICENSE, OSM_COPYRIGHT } from '../style/openhikes-style.ts';
import { styleOf } from './maplibre-style.ts';

// Update the name expressions in place. A fresh style would discard
// the active drawing, route layers and markers.
export function updateLabels(
	map: Pick<MapLibreMap, 'setLayoutProperty'>,
	archives: TileArchives,
	locale: string,
	mode: MapStyle = 'openhikes'
) {
	if (mode === 'carto') return;
	for (const layer of styleOf(archives, locale, mode, 'localrelief', false).layers) {
		if (layer.type !== 'symbol') continue;
		const field = layer.layout?.['text-field'];
		if (field !== undefined) map.setLayoutProperty(layer.id, 'text-field', field);
	}
}

export function crosshairElement(): HTMLElement {
	const crosshair = document.createElement('div');
	crosshair.className = 'maplibre-crosshair';
	crosshair.setAttribute('aria-hidden', 'true');
	return crosshair;
}

export function dotElement(): HTMLElement {
	const dot = document.createElement('div');
	dot.className = 'maplibre-dot';
	dot.setAttribute('role', 'img');

	return dot;
}

// MapLibre treats source credits as HTML. Keep the same compact control
// with links we own, so a catalog supplies only text.
export class MapCredits {
	readonly #container = document.createElement('details');
	readonly #button = document.createElement('summary');
	readonly #inner = document.createElement('div');
	readonly #osm = document.createElement('a');
	readonly #license = document.createElement('a');
	readonly #elevation = document.createElement('a');
	readonly #land = document.createTextNode('');
	readonly #icons = document.createTextNode('');
	#mode: MapStyle;
	#observer?: ResizeObserver;
	#measure?: () => void;

	constructor(mode: MapStyle = 'openhikes') {
		this.#mode = mode;
	}

	// Translations need their height before the opening frame. Observe later
	// changes too, including a font settling or the reader folding the credit.
	observe(map: HTMLElement, changed: (bottom: number) => void) {
		let previous: number | undefined;
		this.#measure = () => {
			const bottom =
				this.#container.getBoundingClientRect().bottom - map.getBoundingClientRect().top;
			if (bottom === previous) return;
			previous = bottom;
			changed(bottom);
		};
		this.#observer = new ResizeObserver(this.#measure);
		this.#observer.observe(this.#container, { box: 'border-box' });
	}
	onAdd() {
		const container = this.#container;
		container.className =
			'maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show';
		container.open = true;
		this.#button.className = 'maplibregl-ctrl-attrib-button';
		this.#inner.className = 'maplibregl-ctrl-attrib-inner';
		this.#osm.href = OSM_COPYRIGHT;
		this.#license.href = LAND_LICENSE;
		this.#license.textContent = '© ESA WorldCover (CC BY 4.0)';
		this.#elevation.href = ELEVATION_LINK;
		this.#elevation.textContent = '© Copernicus DEM';
		for (const link of [this.#osm, this.#license, this.#elevation]) {
			link.target = '_blank';
			link.rel = 'noopener';
		}
		this.#render();
		container.append(this.#button, this.#inner);
		container.ontoggle = () =>
			container.classList.toggle('maplibregl-compact-show', container.open);
		return container;
	}
	setMode(mode: MapStyle) {
		this.#mode = mode;
		if (mode === 'carto') this.#container.open = true;
		this.#render();
		this.#measure?.();
	}
	#render() {
		if (this.#mode === 'carto') {
			this.#inner.replaceChildren(this.#osm);
			return;
		}
		const nodes: (Node | string)[] = [
			this.#osm,
			' · ',
			this.#land,
			' ',
			this.#license,
			' · ',
			this.#icons
		];
		if (MAP_STYLES[this.#mode].relief) nodes.push(' · ', this.#elevation);
		this.#inner.replaceChildren(...nodes);
	}
	translate(t: Catalog) {
		this.#button.title = t.toggleAttribution;
		this.#button.setAttribute('aria-label', t.toggleAttribution);
		this.#osm.textContent = '© ' + t.osmContributors;
		this.#land.data = t.landcover;
		this.#icons.data = t.iconsCredit;
		this.#measure?.();
	}
	close() {
		// OSM Standard tile usage policy requires persistent visible attribution.
		if (this.#mode !== 'carto') this.#container.open = false;
	}
	onRemove() {
		this.#observer?.disconnect();
		this.#container.remove();
	}
}
