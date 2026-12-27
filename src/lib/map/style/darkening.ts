// VectorTileDarkening.swift. Reverse Oklab lightness, keeping the hue.
// Scaling a and b together scales chroma without a round trip through angles.
const ground = { darkest: 0.21, lightest: 0.62, bend: 0.82, chroma: 0.72 };
const ink = { darkest: 0.32, lightest: 0.93, bend: 0.74, chroma: 0.9 };

function linear(hex: string, start: number): number {
	const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function encoded(channel: number): string {
	const value = Math.max(0, Math.min(1, channel));
	const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
	return Math.round(srgb * 255)
		.toString(16)
		.padStart(2, '0');
}

// Björn Ottosson's matrices, as in the app.
function lab(hex: string) {
	const r = linear(hex, 1),
		g = linear(hex, 3),
		b = linear(hex, 5);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return {
		lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	};
}

function channels(lightness: number, a: number, b: number) {
	const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
}

export function darkened(hex: string, isGround: boolean): string {
	const { darkest, lightest, bend, chroma } = isGround ? ground : ink;
	const { lightness, a, b } = lab(hex);
	const target = darkest + (lightest - darkest) * (1 - lightness) ** bend;
	const rgb = (scale: number) => channels(target, a * scale, b * scale);
	// Keep as much chroma as sRGB can show, with the app's tolerance and twelve halvings.
	const outside = (scale: number) => rgb(scale).some((value) => value < -0.0005 || value > 1.0005);
	let low = 0,
		high = chroma;
	if (outside(high)) {
		for (let i = 0; i < 12; i++) {
			const middle = (low + high) / 2;
			if (outside(middle)) high = middle;
			else low = middle;
		}
		high = low;
	}
	return '#' + rgb(high).map(encoded).join('').toUpperCase();
}
