// OpenHikes Android's NwsAlertCoverage. The rings follow land borders to
// within about 10 km so a request in Canada or Mexico usually stays local.
import type { Coordinate } from '#lib/general/geodesy.ts';

const lower48 = [
	// Pacific, then the Strait of Juan de Fuca, Haro Strait and Boundary Pass to the 49th parallel.
	-125.5, 32.4, -125.5, 48.5, -124.8, 48.55, -123.6, 48.31, -123.27, 48.42, -123.22, 48.66, -123.0,
	48.76, -123.33, 49.05,
	// The 49th parallel to the Northwest Angle, Rainy River and the Boundary Waters.
	-95.2, 49.05, -95.2, 49.43, -94.75, 49.43, -94.7, 48.8, -93.8, 48.68, -93.0, 48.68, -92.5, 48.5,
	-91.8, 48.3, -91.0, 48.35, -90.0, 48.15, -89.55, 48.1,
	// Lake Superior north of Isle Royale, St. Marys River, Lake Huron, St. Clair and Detroit rivers.
	-88.4, 48.32, -84.85, 46.95, -84.55, 46.58, -84.2, 46.57, -83.98, 46.52, -84.05, 46.25, -83.9,
	46.1, -83.4, 46.15, -83.42, 45.9, -82.5, 45.35, -82.0, 44.5, -82.1, 43.6, -82.38, 43.0, -82.45,
	42.62, -82.9, 42.38, -83.1, 42.08,
	// Lake Erie, the Niagara River, Lake Ontario and the St. Lawrence River.
	-82.8, 41.72, -82.45, 41.72, -81.0, 42.28, -80.0, 42.45, -79.0, 42.82, -79.0, 42.9, -79.12, 43.05,
	-79.12, 43.28, -79.25, 43.48, -78.7, 43.68, -77.0, 43.7, -76.45, 44.08, -76.3, 44.15, -75.9, 44.4,
	-75.4, 44.78, -74.7, 45.06,
	// The 45th parallel, the Quebec and New Brunswick borders of New Hampshire and Maine.
	-71.55, 45.06, -71.55, 45.33, -71.05, 45.38, -70.85, 45.45, -70.75, 45.7, -70.4, 46.0, -70.3,
	46.45, -70.1, 46.8, -69.3, 47.55, -69.05, 47.5, -68.9, 47.3, -68.33, 47.44, -67.94, 47.24, -67.75,
	47.1, -67.75, 45.95, -67.4, 45.62, -67.22, 45.2, -66.95, 44.86, -66.95, 44.5,
	// The Atlantic, the Straits of Florida west of the Bahamas, and the Gulf of Mexico.
	-67.5, 42.5, -69.0, 40.0, -74.5, 34.0, -79.0, 29.0, -79.55, 27.4, -79.55, 25.0, -80.5, 24.0,
	-83.5, 24.0, -96.9, 25.85,
	// The Rio Grande, then the land border to the Colorado River and the Pacific.
	-97.1, 25.85, -97.55, 25.78, -98.3, 25.98, -99.15, 26.4, -99.6, 27.35, -99.65, 27.65, -100.1,
	28.0, -100.6, 28.6, -100.95, 29.2, -101.45, 29.68, -102.4, 29.7, -102.75, 29.45, -103.0, 29.05,
	-103.15, 28.9, -103.6, 29.05, -104.0, 29.2, -104.45, 29.45, -104.8, 30.0, -105.1, 30.55, -106.0,
	31.3, -106.4, 31.6, -106.6, 31.7, -108.12, 31.7, -108.12, 31.25, -111.1, 31.25, -114.9, 32.42,
	-114.8, 32.75, -117.15, 32.5, -117.6, 32.4
];

const alaska = [
	// The Bering Strait between the Diomedes, then south of Chukotka to the antimeridian.
	-169.0, 72.0, -169.0, 65.55, -172.6, 63.7, -180.0, 60.5, -180.0, 51.0, -160.0, 51.0,
	// The Gulf of Alaska, Dixon Entrance, Portland Canal and the Coast Mountains.
	-136.0, 54.0, -133.2, 54.6, -130.7, 54.65, -130.0, 55.3, -129.95, 56.05, -132.0, 57.0, -133.4,
	58.45, -135.0, 59.85, -136.5, 59.65, -137.4, 59.25, -139.0, 60.4, -140.9, 60.35,
	// The 141st meridian to the Beaufort Sea.
	-140.9, 72.0
];

const nearAleutians = [172.0, 51.0, 180.0, 51.0, 180.0, 55.0, 172.0, 55.0];
const hawaii = [-161.0, 18.5, -154.5, 18.5, -154.5, 22.5, -161.0, 22.5];

/** Puerto Rico, Mona Island and the U.S. Virgin Islands, leaving Tortola and Jost Van Dyke out. */
const puertoRico = [
	-68.0, 17.5, -64.5, 17.5, -64.5, 18.3, -64.66, 18.38, -64.9, 18.4, -65.1, 18.7, -68.0, 18.7
];
const marianas = [144.0, 13.0, 146.5, 13.0, 146.5, 21.0, 144.0, 21.0];
const americanSamoa = [-171.2, -14.7, -168.0, -14.7, -168.0, -10.9, -171.2, -10.9];

const rings = [lower48, alaska, nearAleutians, hawaii, puertoRico, marianas, americanSamoa];

export function mayCover({ latitude, longitude }: Coordinate) {
	const x = longitude === 180 ? -180 : longitude;
	return rings.some((ring) => {
		let inside = false;
		let [a = 0, b = 0] = ring.slice(-2);
		for (let i = 0; i < ring.length; i += 2) {
			const c = ring[i] ?? 0;
			const d = ring[i + 1] ?? 0;
			if (b > latitude !== d > latitude && x < ((a - c) * (latitude - d)) / (b - d) + c)
				inside = !inside;
			a = c;
			b = d;
		}
		return inside;
	});
}
