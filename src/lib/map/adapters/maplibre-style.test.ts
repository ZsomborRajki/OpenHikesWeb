import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ARCHIVES } from '#lib/tiles/tile-manifest.ts';
import { repaint, styleOf } from './maplibre-style.ts';

function recordingMap() {
	const map = {
		getSource: vi.fn(),
		addSource: vi.fn(),
		addLayer: vi.fn(),
		removeLayer: vi.fn(),
		removeSource: vi.fn(),
		setPaintProperty: vi.fn()
	};
	return map;
}

describe('switching between OpenHikes maps', () => {
	it('repaints the same layers and leaves the vector sources alone', () => {
		const map = recordingMap();
		repaint(map, styleOf(DEFAULT_ARCHIVES, 'en', 'dark', 'local'));
		expect(map.setPaintProperty).toHaveBeenCalledWith('earth', 'fill-color', '#1C1E20');
		expect(map.removeSource).not.toHaveBeenCalled();
		expect(map.addSource).not.toHaveBeenCalled();
		expect(map.addLayer).not.toHaveBeenCalled();
	});
	it('uses distinct tile addresses for contours in feet', () => {
		const map = recordingMap();
		const imperial = styleOf(DEFAULT_ARCHIVES, 'en', 'terrain', 'local', true);
		repaint(map, imperial);
		expect(map.addSource).toHaveBeenCalledWith(
			'relief',
			expect.objectContaining({ tiles: ['local://light/{z}/{x}/{y}?feet'] })
		);
	});
	it('inserts the slope image behind water and replaces only its local source', () => {
		const map = recordingMap();
		const terrain = styleOf(DEFAULT_ARCHIVES, 'en', 'terrain', 'local');
		repaint(map, terrain);
		expect(map.addLayer).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'relief' }),
			'water-glow'
		);
		expect(map.addSource).toHaveBeenCalledExactlyOnceWith('relief', terrain.sources.relief);
		map.getSource.mockReturnValue(terrain.sources.relief);
		const night = styleOf(DEFAULT_ARCHIVES, 'en', 'terrainDark', 'local');
		repaint(map, night);
		expect(map.removeLayer).toHaveBeenCalledExactlyOnceWith('relief');
		expect(map.removeSource).toHaveBeenCalledExactlyOnceWith('relief');
		expect(map.addSource).toHaveBeenLastCalledWith('relief', night.sources.relief);
		repaint(map, styleOf(DEFAULT_ARCHIVES, 'en', 'openhikes', 'local'));
		expect(map.removeSource).toHaveBeenCalledTimes(2);
		expect(map.addSource).toHaveBeenCalledTimes(2);
	});
});
