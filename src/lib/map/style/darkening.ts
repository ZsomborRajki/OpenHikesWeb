// VectorTileDarkening.swift. Unlisted colors keep their hue in Oklab.
// Scaling both chromatic components together avoids a round trip through
// polar coordinates. Only reduce the chroma further to fit inside sRGB.
type Triple = readonly [number, number, number];

function linear(byte: number): number {
	const c = byte / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function encoded(channel: number): string {
	const c = Math.max(0, Math.min(1, channel));
	const value = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
	return Math.round(255 * value)
		.toString(16)
		.padStart(2, '0');
}

function lab(hex: string): Triple {
	const rgb = Number.parseInt(hex.slice(1), 16);
	const r = linear(rgb >> 16);
	const g = linear((rgb >> 8) & 255);
	const b = linear(rgb & 255);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	];
}

function channels(lightness: number, a: number, b: number): Triple {
	const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
}

export function darkened(hex: string, ground: boolean): string {
	const [l, a, b] = lab(hex);
	const lightness = ground ? 0.21 + 0.41 * (1 - l) ** 0.82 : 0.32 + 0.61 * (1 - l) ** 0.74;
	const rgb = (scale: number) => channels(lightness, scale * a, scale * b);
	const fits = (scale: number) => rgb(scale).every((c) => c >= -0.0005 && c <= 1.0005);
	let high = ground ? 0.72 : 0.9;
	let low = 0;
	if (!fits(high)) {
		for (let i = 0; i < 12; i++) {
			const middle = (low + high) / 2;
			if (fits(middle)) low = middle;
			else high = middle;
		}
		high = low;
	}
	return '#' + rgb(high).map(encoded).join('').toUpperCase();
}
