import { describe, it, expect } from 'vitest';
import { waymark, signDrawing } from './waymarks.ts';

const route = { id: 1, network: 1, ref: null, name: null };
describe('a waymark sign', () => {
	it('draws a background, both foregrounds and short text with a network frame', () => {
		const sign = waymark({ ...route, symbol: 'blue:white_circle:grey_bar:blue_x:E4:red' });
		expect(sign).toEqual({
			rank: 1,
			icon: 'waymark:1:white_circle:grey_bar:blue_x',
			text: 'E4',
			ink: '#E0260D'
		});
		const drawn = signDrawing(sign?.icon ?? '');
		expect(drawn?.frame).toBe('#006666');
		expect(drawn?.parts.map((p) => p.color)).toEqual(['#FFFFFF', '#808080', '#0833FF']);
		expect(signDrawing('carto-natural-peak')).toBeUndefined();
	});
	it('drops unknown figures, never interpreting a tag as an image address or a path', () => {
		expect(waymark({ ...route, symbol: 'red:white:red_unknown:topsecret' })).toMatchObject({
			icon: 'waymark:1:white',
			text: ''
		});
		expect(waymark({ ...route, symbol: 'red:white:red_dot:blue_fork' })).toMatchObject({
			icon: 'waymark:1:white:red_dot:blue_fork',
			text: ''
		});
		expect(waymark({ ...route, symbol: 'red:white:red_dot:E3' })).toMatchObject({
			text: 'E3',
			ink: '#000000'
		});
		expect(waymark({ ...route, symbol: 'red:constructor:toString' })).toBeUndefined();
	});
	it('keeps a whole reference, a short name or the initials on a white field', () => {
		expect(waymark({ ...route, ref: 'G R 11' })).toMatchObject({
			text: 'GR11',
			icon: 'waymark:1:white'
		});
		expect(waymark({ ...route, ref: 'GR123456789' })).toBeUndefined();
		expect(waymark({ ...route, name: 'E1' })).toMatchObject({ text: 'E1' });
		expect(waymark({ ...route, name: 'Sierra Nevada 2' })).toMatchObject({ text: 'SN2' });
		expect(waymark({ ...route, name: 'Lakeshore' })).toMatchObject({ text: 'Lakes' });
		expect(waymark(route)).toBeUndefined();
	});
});
