// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { DEFAULT_ARCHIVES } from '#lib/tiles/tile-manifest.ts';
import { MapCredits, updateLabels, dotElement, crosshairElement } from './maplibre-language.ts';

describe('the language of the vector map', () => {
	it('updates symbol labels without replacing the map and skips raster Carto', () => {
		const setLayoutProperty = vi.fn();
		updateLabels({ setLayoutProperty }, DEFAULT_ARCHIVES, 'de-AT', 'carto');
		expect(setLayoutProperty).not.toHaveBeenCalled();
		updateLabels({ setLayoutProperty }, DEFAULT_ARCHIVES, 'de-AT');
		expect(setLayoutProperty).toHaveBeenCalledWith(
			'points-basemap',
			'text-field',
			expect.any(Array)
		);
		expect(JSON.stringify(setLayoutProperty.mock.calls)).toContain('de-AT');
		expect(dotElement().getAttribute('role')).toBe('img');
		expect(crosshairElement().getAttribute('aria-hidden')).toBe('true');
	});
	it('measures translated credits immediately and reports only later changes in coverage', () => {
		const credits = new MapCredits();
		const node = credits.onAdd();
		const map = document.createElement('div');
		map.append(node);
		const changed = vi.fn();
		const disconnect = vi.fn();
		const observe = vi.fn();
		let resize: (() => void) | undefined;
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(update: () => void) {
					resize = update;
				}
				observe = observe;
				disconnect = disconnect;
			}
		);
		try {
			let rows = 2;
			map.getBoundingClientRect = () => new DOMRect(0, 10, 320, 480);
			node.getBoundingClientRect = () =>
				new DOMRect(0, 20, 300, node.textContent.includes(de.landcover) ? rows * 20 : 20);
			credits.observe(map, changed);
			expect(observe).toHaveBeenCalledWith(node, { box: 'border-box' });
			credits.translate(de);
			expect(changed).toHaveBeenLastCalledWith(50);
			resize?.();
			expect(changed).toHaveBeenCalledTimes(1);
			rows = 3;
			resize?.();
			credits.translate(en);
			expect(changed.mock.calls).toEqual([[50], [70], [30]]);
			credits.onRemove();
			expect(disconnect).toHaveBeenCalledOnce();
		} finally {
			vi.unstubAllGlobals();
		}
	});
	it('shows translated credit text in the open control without interpreting HTML', () => {
		const credits = new MapCredits();
		const node = credits.onAdd();
		document.body.append(node);
		credits.translate(en);
		expect(node.open).toBe(true);
		node.dispatchEvent(new Event('toggle'));
		expect(node.classList.contains('maplibregl-compact-show')).toBe(true);
		expect(node.querySelector('summary')?.title).toBe('Toggle attribution');
		credits.translate({ ...en, landcover: '<img>', toggleAttribution: 'Quellen' });
		expect(node.querySelector('img')).toBeNull();
		expect(node.textContent).toContain('<img>');
		expect(node.querySelector('summary')?.getAttribute('aria-label')).toBe('Quellen');
		expect(node.open).toBe(true);
		expect(node.querySelectorAll('a')).toHaveLength(2);
		credits.setMode('terrainDark');
		expect(node.querySelectorAll('a')).toHaveLength(3);
		expect(node.textContent).toContain('Copernicus DEM');
		credits.close();
		expect(node.open).toBe(false);
		credits.setMode('carto');
		expect(node.open).toBe(true);
		expect(node.querySelectorAll('a')).toHaveLength(1);
		credits.close();
		expect(node.open).toBe(true);
		credits.onRemove();
		expect(node.isConnected).toBe(false);
	});
});
