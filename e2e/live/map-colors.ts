import type { Page } from '@playwright/test';

// Scan only exposed map, clear of the chart and its key.
export async function hasMapColors(page: Page, colors: number[]): Promise<boolean> {
	const shot = await page.screenshot({
		clip: { x: 510, y: 70, width: 670, height: 440 },
		scale: 'css'
	});
	return page.evaluate(
		async ({ data, colors }) => {
			const image = new Image();
			image.src = 'data:image/png;base64,' + data;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.width;
			canvas.height = image.height;
			const context = canvas.getContext('2d');
			if (!context) return false;
			context.drawImage(image, 0, 0);
			const pixels = context.getImageData(0, 0, image.width, image.height).data;
			const missing = new Set(colors);
			for (let i = 0; i < pixels.length; i += 4) {
				const rgb = ((pixels[i] ?? 0) << 16) | ((pixels[i + 1] ?? 0) << 8) | (pixels[i + 2] ?? 0);
				missing.delete(rgb);
				if (!missing.size) return true;
			}
			return false;
		},
		{ data: shot.toString('base64'), colors }
	);
}
