import { mount } from './form.ts';
import type { Library } from './selection.ts';

const sample: Library = {
	choices: () => [
		{
			id: 'ridge',
			title: 'Ridge walk',
			notes: 'Look for the bridge.',
			day: '2026-03-01',
			listing: null,
			data: {
				route: [
					{ latitude: 48, longitude: 10, elevation: 530 },
					{ latitude: 48.001, longitude: 10.001, elevation: 580 },
					{ latitude: 48.002, longitude: 10.003, elevation: 550 }
				],
				places: [
					{
						latitude: 48.001,
						longitude: 10.001,
						name: 'Lookout',
						symbol: 'viewpoint',
						note: 'View to the west.'
					}
				]
			}
		},
		{
			id: 'lake',
			title: 'Lake path',
			listing: 'osm:r/42',
			notes: '',
			day: '2026-03-02',
			data: null
		}
	]
};

if (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
	mount(sample, async (signal) => {
		const response = await fetch('/challenge', { signal, method: 'POST', redirect: 'error' });
		if (!response.ok) throw new Error();
		return response.text();
	});
