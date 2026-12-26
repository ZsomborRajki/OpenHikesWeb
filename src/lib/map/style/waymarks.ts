// OSMCSymbol.swift, WaymarkShapes.swift and WaymarkSign.swift. An image
// key contains only the network and known paints and shapes. Label text
// stays in the tile, never in the map's long-lived image registry.
import type { MarkedRoute } from '../routes/route-square.ts';

const paints: Readonly<Record<string, string>> = {
	black: '#000000',
	blue: '#0833FF',
	brown: '#96521C',
	gray: '#808080',
	green: '#57AD00',
	orange: '#FFA305',
	purple: '#B30FBD',
	red: '#E0260D',
	white: '#FFFFFF',
	yellow: '#E8E029'
};
const frames = ['', '#006666', '#FCA305', '#142EEB', '#B20303'];
// Paths in a twelve-unit square. An explicit width means stroke, otherwise fill.
type Shape = [path: string, width?: number];
const diamond = 'M6 1.5 10.5 6 6 10.5 1.5 6Z';
const triangle = 'M6 2 10 10 2 10Z';
const disc = 'M3 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0';
const block = 'M3 3h6v6H3Z';
const backgrounds: Readonly<Record<string, Shape>> = {
	plain: ['M0 0H12V12H0Z'],
	frame: ['M1 1H11V11H1Z', 2],
	round: ['M1 6a5 5 0 1 0 10 0a5 5 0 1 0 -10 0'],
	circle: ['M1.5 6a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0', 1.5]
};
const marks: Readonly<Record<string, Shape>> = {
	bar: ['M0 4H12V8H0Z'],
	stripe: ['M4 0H8V12H4Z'],
	cross: ['M0 6H12M6 0V12', 3],
	lower: ['M0 6H12V12H0Z'],
	right: ['M6 0H12V12H6Z'],
	slash: ['M0 12L12 0', 3],
	backslash: ['M0 0L12 12', 3],
	x: ['M0 12L12 0M0 0L12 12', 3],
	dot: [disc],
	circle: [disc, 1.5],
	rectangle: [block],
	rectangle_line: [block, 1.5],
	diamond: [diamond],
	diamond_line: [diamond, 1.5],
	diamond_left: ['M6 1.5 1.5 6 6 10.5Z'],
	diamond_right: ['M6 1.5 10.5 6 6 10.5Z'],
	triangle: [triangle],
	triangle_line: [triangle, 1.5],
	triangle_turned: ['M2 2H10L6 10Z'],
	pointer: ['M2 2 10 6 2 10Z'],
	corner: ['M0 0H6L0 6Z'],
	L: ['M4 2V10H10', 2],
	turned_T: ['M6 2V10M2 10H10', 2],
	fork: ['M6 10V6M2 2L6 6 10 2', 2],
	arch: ['M2 10a4 4 0 0 1 8 0', 2]
};

function paint(value = '') {
	if (value === 'grey') return paints.gray;
	return Object.hasOwn(paints, value) ? paints[value] : undefined;
}
function part(field = '', ground = false) {
	const index = field.indexOf('_');
	const color = paint(index === -1 ? field : field.slice(0, index));
	const shape = index === -1 ? 'plain' : field.slice(index + 1);
	const paths = ground ? backgrounds : marks;
	if (!color || !Object.hasOwn(paths, shape)) return;
	const path = paths[shape];
	if (path) return { color, path };
}
export function signDrawing(key: string) {
	const [prefix, number, ground, ...symbols] = key.split(':');
	const frame = frames[Number(number)];
	if (prefix !== 'waymark' || !frame) return;
	return {
		frame,
		parts: [part(ground, true), ...symbols.map((field) => part(field))].filter(
			(value) => value !== undefined
		)
	};
}

const letters = new Intl.Segmenter();
function short(text: string, limit: number) {
	if (text.length <= limit) return text;
	let result = '';
	let count = 0;
	for (const { segment } of letters.segment(text)) {
		if (count++ === limit) break;
		result += segment;
	}
	return result;
}
function reference({ ref, name }: MarkedRoute) {
	if (ref) return ref.replace(/\s/gu, '');
	if (!name) return '';
	if (name === short(name, 5)) return name;
	const initials = name.replace(/[^\p{Lu}\p{N}]/gu, '');
	return short(initials.length > 1 ? initials : name.replace(/\s/gu, ''), 5);
}
export function waymark(route: MarkedRoute) {
	const [, background, first, ...extra] = (route.symbol ?? '')
		.split(':')
		.map((word) => word.trim());
	const rank = Math.max(route.network, 1);
	const prefix = 'waymark:' + String(rank) + ':';
	if (!part(background, true)) {
		const text = reference(route);
		// Keep a reference whole within the app's 48-pixel sign limit.
		if (!text || short(text, 7) !== text) return;
		return { rank, icon: prefix + 'white', text, ink: paints.black };
	}
	const second =
		extra.length >= 3 || (extra.length === 1 && part(extra[0])) ? extra.shift() : undefined;
	const [words = '', ink] = extra;
	const symbols = [first, second].filter((field) => part(field));
	const icon = prefix + [background, ...symbols].join(':');
	return {
		rank,
		icon,
		text: short(words, 4) === words ? words : '',
		ink: paint(ink) ?? paints.black
	};
}
