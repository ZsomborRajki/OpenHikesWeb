import type { Map as MapLibreMap } from 'maplibre-gl';
import { darkColor } from '../style/dark-palette.ts';
import { signDrawing } from '../style/waymarks.ts';
import { pointIconIds } from '../style/point-layers.ts';
const ICON_PIXEL_RATIO = 2;
/** Every point icon, drawn to pixels once. One that fails to load is left out, and its points drawn without it. */
export async function loadIcons(): Promise<ReadonlyMap<string, ImageData>> {
	const loaded = await Promise.all(
		pointIconIds().map(async (id) => {
			try {
				return [id, await iconPixels(`/map/icons/${id}.svg`)] as const;
			} catch {
				return null;
			}
		})
	);
	return new Map(loaded.filter((entry) => entry !== null));
}

async function iconPixels(url: string): Promise<ImageData> {
	const image = new Image();
	image.src = url;
	await image.decode();
	const canvas = document.createElement('canvas');
	canvas.width = image.naturalWidth * ICON_PIXEL_RATIO;
	canvas.height = image.naturalHeight * ICON_PIXEL_RATIO;
	const context = canvas.getContext('2d');
	if (context === null) throw new Error('No canvas to draw an icon on.');
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return context.getImageData(0, 0, canvas.width, canvas.height);
}

// A missing local symbol is drawn on demand from a fixed set of paths.
// Artwork and point icons both use two pixels per CSS pixel.
function waymarkPixels(id: string): ImageData | undefined {
	const sign = signDrawing(id);
	if (!sign) return;
	const canvas = document.createElement('canvas');
	canvas.height = canvas.width = 16 * ICON_PIXEL_RATIO;
	const context = canvas.getContext('2d');
	if (!context) return;
	context.scale(ICON_PIXEL_RATIO, ICON_PIXEL_RATIO);
	context.fillStyle = sign.frame;
	context.fillRect(0, 0, 16, 16);
	context.translate(1.2, 1.2);
	context.scale(13.6 / 12, 13.6 / 12);
	context.fillStyle = 'white';
	context.fillRect(0, 0, 12, 12);
	context.beginPath();
	context.rect(0, 0, 12, 12);
	context.clip();
	for (const {
		color,
		path: [path, width]
	} of sign.parts) {
		if (width) {
			context.lineWidth = width;
			context.strokeStyle = color;
			context.stroke(new Path2D(path));
		} else {
			context.fillStyle = color;
			context.fill(new Path2D(path));
		}
	}
	return context.getImageData(0, 0, canvas.width, canvas.height);
}

// Carto icons are flat tints. Use the same alpha mask for both, and keep
// the original pixels for switching back without fetching the SVG again.
function nightIcon(id: string, icon: ImageData): ImageData {
	const hex = darkColor('#' + id.slice(-6), 'icon');
	const rgb = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
	const tinted = new ImageData(new Uint8ClampedArray(icon.data), icon.width, icon.height);
	for (let i = 0; i < tinted.data.length; i += 4) tinted.data.set(rgb, i);
	return tinted;
}

export function installIcons(
	map: MapLibreMap,
	icons: ReadonlyMap<string, ImageData>,
	dark: boolean
) {
	const pixels = (id: string, image: ImageData) => (dark ? nightIcon(id, image) : image);
	map.setMissingStyleImageResolver((id) => {
		const source = icons.get(id);
		const icon = source ? pixels(id, source) : waymarkPixels(id);
		if (icon !== undefined && !map.hasImage(id))
			map.addImage(id, icon, { pixelRatio: ICON_PIXEL_RATIO });
	});
	return (next: boolean) => {
		dark = next;
		for (const [id, icon] of icons) if (map.hasImage(id)) map.updateImage(id, pixels(id, icon));
	};
}
