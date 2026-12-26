import { pointIconIds } from '../style/point-layers.ts';
export const ICON_PIXEL_RATIO = 2;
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
