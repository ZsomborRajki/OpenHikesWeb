import type { Locate } from '../map-controls.ts';

/** Read just one fix after a press, even if the browser already has permission. */
export const browserLocation: Locate = () =>
	new Promise((resolve) => {
		try {
			navigator.geolocation.getCurrentPosition(
				({ coords: { latitude, longitude, accuracy } }) => {
					resolve({ latitude, longitude, accuracy });
				},
				(error) => {
					resolve(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable');
				},
				{ timeout: 15000 }
			);
		} catch {
			// The API can be missing altogether, for instance outside a secure context.
			resolve('unavailable');
		}
	});
