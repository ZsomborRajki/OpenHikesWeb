import { signDrawing } from '../style/waymarks.ts';
import { iconName, pointIconIds } from '../style/point-layers.ts';
export const ICON_PIXEL_RATIO = 2;
/** Every point icon, drawn to pixels once. One that fails to load is left out, and its points drawn without it. */
export async function loadIcons(): Promise<ReadonlyMap<string, ImageData>> {
	const loaded = new Map<string, ImageData>();
	await Promise.all(
		pointIconIds().map(async (id) => {
			try {
				await addIcon(loaded, id);
			} catch {
				// A failed local asset need not prevent starting the map.
			}
		})
	);
	return loaded;
}

async function addIcon(icons: Map<string, ImageData>, id: string): Promise<void> {
	const image = new Image();
	image.src = `/map/icons/${id}.svg`;
	await image.decode();
	const canvas = document.createElement('canvas');
	canvas.width = image.naturalWidth * ICON_PIXEL_RATIO;
	canvas.height = image.naturalHeight * ICON_PIXEL_RATIO;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (context === null) throw new Error('No canvas to draw an icon on.');
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	icons.set(id, context.getImageData(0, 0, canvas.width, canvas.height));
	const dark = iconName(id, true);
	if (dark === id) return;
	context.globalCompositeOperation = 'source-in';
	context.fillStyle = '#' + dark.slice(-6);
	context.fillRect(0, 0, canvas.width, canvas.height);
	icons.set(dark, context.getImageData(0, 0, canvas.width, canvas.height));
}

// A missing local symbol is drawn on demand from a fixed set of paths.
// Artwork and point icons both use two pixels per CSS pixel.
export function waymarkPixels(id: string): ImageData | undefined {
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
