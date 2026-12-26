//
// The sketch map, as a test reads it and presses it. The one place the
// suites know how the stand-in map is built.
//

import type { Locator, Page } from '@playwright/test';

function map(page: Page): Locator {
	return page.getByRole('region', { name: 'Map', exact: true });
}

/** The pin named `name`: "Start", "Finish", "Start and finish", or a place's name. */
export function pin(page: Page, name: string): Locator {
	return map(page).getByRole('img', { name, exact: true });
}

/** The dot a scrub moves along the hike. */
export function highlight(page: Page): Locator {
	return map(page).getByRole('img', { name: 'Position on the hike' });
}

/** The hike's line, drawn in the hiker's color. */
export function hikeLine(page: Page): Locator {
	return map(page).locator('path.sketch-line');
}

/** A line's width without the stroke, which stays the same weight at every zoom. */
export async function hikeWidth(page: Page): Promise<number> {
	return hikeLine(page).evaluate((line: SVGPathElement) => line.getBBox().width);
}

/** The stretches of the hike's line drawn in a step of the route scale, in route order. */
export function shadedStretches(page: Page): Locator {
	return map(page).locator('path.sketch-stretch');
}

/** The step of the route scale each shaded stretch is drawn in, in route order. */
export async function stretchShades(page: Page): Promise<string[]> {
	return shadedStretches(page).evaluateAll((paths) =>
		paths.map((path) => /\bsketch-shade-(\w+)/.exec(path.getAttribute('class') ?? '')?.[1] ?? '')
	);
}

/** The color each shaded stretch is drawn in, in route order, as the browser computes it. */
export async function stretchColors(page: Page): Promise<string[]> {
	return shadedStretches(page).evaluateAll((paths) =>
		paths.map((path) => getComputedStyle(path).stroke)
	);
}

export function casing(page: Page): Locator {
	return map(page).locator('path.sketch-casing');
}

/** The edge round a line drawn in the route scale. */
export function shadedCasing(page: Page): Locator {
	return map(page).locator('path.sketch-casing-shaded');
}

/**
 * How far the edge round a line drawn in the route scale stands apart from
 * the sheet under it, as WCAG measures contrast: 1 for none, 21 for black on
 * white.
 */
export async function shadedCasingContrast(page: Page): Promise<number> {
	const edge = await shadedCasing(page).evaluate((path) => getComputedStyle(path).stroke);
	const ground = await map(page)
		.locator('.sketch-map')
		.evaluate((sheet) => getComputedStyle(sheet).backgroundColor);
	const [lighter = 0, darker = 0] = [luminance(edge), luminance(ground)].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}

/** The relative luminance of an opaque "rgb(r, g, b)", as WCAG defines it. */
function luminance(color: string): number {
	const [red = 0, green = 0, blue = 0] = (color.match(/\d+(?:\.\d+)?/g) ?? []).map((text) => {
		const channel = Number(text) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The legs of a trail being drawn, as each is stroked: following a path or straight on purpose, without a path, or waiting for one. */
const LEG_PATTERNS = {
	solid: 'path.sketch-line-solid',
	longDashes: 'path.sketch-line-long-dashes',
	shortDashes: 'path.sketch-line-short-dashes'
} as const;

/** The line a trail's legs are drawn in, in `pattern`: one path, a piece a leg. */
export function legLine(page: Page, pattern: keyof typeof LEG_PATTERNS): Locator {
	return map(page).locator(LEG_PATTERNS[pattern]);
}

/** How many legs the line in `pattern` is drawn as, and how many points each has. */
export async function legPoints(page: Page, pattern: keyof typeof LEG_PATTERNS): Promise<number[]> {
	const line = legLine(page, pattern);
	// Let getAttribute wait for the lazy map to draw before an edit reads its original geometry.
	const data = (await line.getAttribute('d')) ?? '';
	return data
		.split('M')
		.filter((piece) => piece.trim() !== '')
		.map((piece) => piece.split('L').length);
}

/** The faint ways a leg could take instead. */
export function alternatives(page: Page): Locator {
	return map(page).locator('path.sketch-alternative');
}

/** What an edit cut off the route, gray under it. */
export function removedLine(page: Page): Locator {
	return map(page).locator('path.sketch-removed');
}

/** The stretch an edit works on, in orange dashes over the route. */
export function pickedLine(page: Page): Locator {
	return map(page).locator('path.sketch-picked');
}

/** The stops of a trail being drawn: a button a pin. */
export function stops(page: Page): Locator {
	return map(page).getByRole('button', { name: /^Stop \d+/ });
}

/** The stop named `name`: "Stop 1, Start", "Stop 2", "Stop 3, Destination". */
export function stop(page: Page, name: string): Locator {
	return marker(page, name);
}

/**
 * The marker named `name` that can be moved: a stop, a handle of a route
 * being edited, "Start handle on the map", or the spot it is pulled through.
 */
export function marker(page: Page, name: string): Locator {
	return map(page).getByRole('button', { name, exact: true });
}

/**
 * Clicks the map `across` and `down` its uncovered part, each from 0 to 1,
 * so a test presses bare map whichever way the panel is laid out.
 */
export async function pressMap(page: Page, across: number, down: number): Promise<void> {
	// The panel can appear before the lazy map is ready to take a press.
	await mapSurface(page).waitFor({ state: 'visible' });
	const panel = page.getByRole('main');
	const [window, covered, layout] = [
		page.viewportSize(),
		await panel.boundingBox(),
		await panel.getAttribute('data-layout')
	];
	if (window === null || covered === null)
		throw new Error('The page has no panel to press around.');
	const left = layout === 'sidePanel' ? covered.x + covered.width : 0;
	const bottom = layout === 'sidePanel' ? window.height : covered.y;
	await page.mouse.click(left + (window.width - left) * across, bottom * down);
}

/**
 * Where on the page the point `fraction` of the way along `path` is drawn,
 * or `beside` pixels off it to its right, square to the line there.
 */
export async function pointAlong(
	path: Locator,
	fraction: number,
	beside = 0
): Promise<{ x: number; y: number }> {
	return path.evaluate(
		(element, [share, off]) => {
			const line = element as SVGPathElement;
			const length = line.getTotalLength() * share;
			const point = line.getPointAtLength(length);
			const [before, after] = [
				line.getPointAtLength(length - 1),
				line.getPointAtLength(length + 1)
			];
			const [dx, dy] = [after.x - before.x, after.y - before.y];
			const run = Math.hypot(dx, dy) || 1;
			const sheet = line.ownerSVGElement?.getBoundingClientRect() ?? new DOMRect();
			return {
				x: sheet.left + point.x - (dy / run) * off,
				y: sheet.top + point.y + (dx / run) * off
			};
		},
		[fraction, beside] as const
	);
}

/**
 * Clicks a trail's solid line `fraction` of the way along it, from 0 to 1,
 * or `beside` pixels off it, and says where on the page.
 */
export async function pressLine(
	page: Page,
	fraction: number,
	beside = 0
): Promise<{ x: number; y: number }> {
	const at = await pointAlong(legLine(page, 'solid'), fraction, beside);
	await page.mouse.click(at.x, at.y);
	return at;
}

/** Clicks the first faint way a leg could take instead, halfway along it. */
export async function pressAlternative(page: Page): Promise<void> {
	const { x, y } = await pointAlong(alternatives(page).first(), 0.5);
	await page.mouse.click(x, y);
}

/** Drags the marker named `name`, a stop or a handle, `by` pixels across and down, and lets it go. */
export async function dragMarker(
	page: Page,
	name: string,
	by: { readonly x: number; readonly y: number }
): Promise<void> {
	await (
		await takeMarker(page, name, by)
	)();
}

/**
 * Takes the marker named `name` and moves it `by` pixels across and down,
 * holding it there until the function it gives is called.
 */
export async function takeMarker(
	page: Page,
	name: string,
	by: { readonly x: number; readonly y: number }
): Promise<() => Promise<void>> {
	const box = await marker(page, name).boundingBox();
	if (box === null) throw new Error(`The marker ${name} is not on the map.`);
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + by.x / 2, y + by.y / 2, { steps: 4 });
	await page.mouse.move(x + by.x, y + by.y, { steps: 4 });
	return () => page.mouse.up();
}

/**
 * Drags the marker named `name` onto the solid line `fraction` of the way
 * along it, from 0 to 1, and lets it go there.
 */
export async function dragMarkerOnto(page: Page, name: string, fraction: number): Promise<void> {
	const box = await marker(page, name).boundingBox();
	if (box === null) throw new Error(`The marker ${name} is not on the map.`);
	const to = await pointAlong(legLine(page, 'solid'), fraction);
	const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
	await page.mouse.move(to.x, to.y, { steps: 4 });
	await page.mouse.up();
}

/** The map itself, as the keyboard reaches it: what Enter presses the middle of. */
export function mapSurface(page: Page): Locator {
	return map(page).getByRole('region', { name: 'Sketch map' });
}

/** The ring that marks where Enter on the focused map puts a stop. */
export function crosshair(page: Page): Locator {
	return map(page).locator('.sketch-crosshair');
}

export async function pressFirstTrail(page: Page, touch: boolean): Promise<void> {
	const { x, y } = await pointAlong(hikeLine(page).first(), 0.5);
	if (touch) await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
}

/** Keep the canvas even while the sketch replaces it with SVG. */
export async function loseSketchContext(page: Page) {
	const canvas = await map(page)
		.locator('canvas')
		.evaluateHandle((element) => {
			element.dispatchEvent(new Event('contextlost'));
			return element;
		});
	return async () => {
		await canvas.evaluate((element) => element.dispatchEvent(new Event('contextrestored')));
		await canvas.dispose();
	};
}

// Find two opaque magenta centers on a horizontal line, separated by
// clear ground. Read the actual border pixels too, independent of CSS.
export async function isolatedDots(page: Page) {
	return map(page)
		.locator('canvas')
		.evaluate((canvas: HTMLCanvasElement) => {
			const { width, height } = canvas;
			const pixels = canvas.getContext('2d')?.getImageData(0, 0, width, height).data;
			if (!pixels) return null;
			let left = width,
				right = 0,
				top = height,
				bottom = 0;
			const magenta = (i: number) =>
				pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255 && pixels[i + 3] === 255;
			for (let i = 0; i < pixels.length; i += 4) {
				if (!magenta(i)) continue;
				const x = (i / 4) % width,
					y = Math.floor(i / 4 / width);
				left = Math.min(x, left);
				right = Math.max(x, right);
				top = Math.min(y, top);
				bottom = Math.max(y, bottom);
			}
			const row = Math.floor((top + bottom) / 2);
			const index = (x: number) => 4 * (row * width + x);
			if (right - left < 20 || pixels[index(Math.floor((left + right) / 2)) + 3] !== 0) return null;
			const rect = canvas.getBoundingClientRect();
			const ring = () => {
				let green = -1;
				for (let x = left - 1; x >= left - Math.ceil((3 * width) / rect.width); x--) {
					const edge = index(x);
					if ((pixels[edge + 3] ?? 0) > 100) green = Math.max(green, pixels[edge + 1] ?? 0);
				}
				return green;
			};
			const green = ring();
			if (green < 0) return null;
			return {
				border: green > 150 ? 'white' : 'black',
				x: rect.left + ((left + 1) * rect.width) / width,
				y: rect.top + ((row + 0.5) * rect.height) / height
			};
		});
}
