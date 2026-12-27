import { NO_INSETS, type Insets } from '../map-surface.ts';

interface Camera {
	isMoving(): boolean;
	on(event: 'moveend', update: () => void): { unsubscribe(): void };
}

// A horizontal pan must end at the same latitude even if the credits fold
// during the gesture. Keep using the old rectangle until the last frame,
// then let layout save that frame's center and apply the latest measurements.
export function mapPadding(map: Camera, layout: (insets: Insets) => void, settled: () => void) {
	let panel = NO_INSETS;
	let bottom = 0;
	let pending = false;
	let applying = false;
	let destroyed = false;

	function apply() {
		if (destroyed || !pending || map.isMoving()) return;
		pending = false;
		applying = true;
		try {
			layout({ ...panel, top: Math.max(panel.top, bottom) });
		} finally {
			applying = false;
		}
		settled();
	}

	const listener = map.on('moveend', () => {
		// A nonanimated camera correction fires its own movement events.
		// Leave the original event dispatch before starting it.
		if (applying || map.isMoving()) return;
		if (pending) queueMicrotask(apply);
		else settled();
	});

	return {
		panel(insets: Insets) {
			panel = insets;
			pending = true;
			apply();
		},
		credits: (height: number) => {
			bottom = height;
			pending = true;
			apply();
		},
		destroy() {
			destroyed = true;
			listener.unsubscribe();
		}
	};
}
