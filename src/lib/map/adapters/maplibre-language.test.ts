// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { DEFAULT_ARCHIVES } from '#lib/tiles/tile-manifest.ts';
import { MapCredits, updateLabels, dotElement, crosshairElement } from './maplibre-language.ts';

describe('the language of the vector map', () => {
	it('updates symbol labels without replacing the map', () => {
		const setLayoutProperty = vi.fn();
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
		credits.close();
		expect(node.open).toBe(false);
		credits.onRemove();
		expect(node.isConnected).toBe(false);
	});
});
