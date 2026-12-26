import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import type { Catalog } from '#lib/general/catalog.ts';
import { TILE_SERVER, type TileArchives } from '#lib/tiles/tile-manifest.ts';
import { openHikesStyle, OSM_COPYRIGHT, LAND_LICENSE } from '../style/openhikes-style.ts';

export function styleOf(
	archives: TileArchives,
	language: string,
	dark: boolean
): StyleSpecification {
	return openHikesStyle({
		tileServer: TILE_SERVER,
		dark,
		archives,
		language
	}) as unknown as StyleSpecification;
}

// Update the name expressions in place. A fresh style would discard
// the active drawing, route layers and markers.
export function updateLabels(
	map: Pick<MapLibreMap, 'setLayoutProperty'>,
	archives: TileArchives,
	locale: string
) {
	for (const layer of styleOf(archives, locale, false).layers) {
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
	readonly #osm = document.createElement('a');
	readonly #land = document.createTextNode('');
	readonly #icons = document.createTextNode('');
	#observer?: ResizeObserver;
	#measure?: () => void;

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
		const inner = document.createElement('div');
		inner.className = 'maplibregl-ctrl-attrib-inner';
		this.#osm.href = OSM_COPYRIGHT;
		const license = document.createElement('a');
		license.href = LAND_LICENSE;
		license.textContent = '© ESA WorldCover (CC BY 4.0)';
		for (const link of [this.#osm, license]) {
			link.target = '_blank';
			link.rel = 'noopener';
		}
		inner.append(this.#osm, ' · ', this.#land, ' ', license, ' · ', this.#icons);
		container.append(this.#button, inner);
		container.ontoggle = () =>
			container.classList.toggle('maplibregl-compact-show', container.open);
		return container;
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
		this.#container.open = false;
	}
	onRemove() {
		this.#observer?.disconnect();
		this.#container.remove();
	}
}
