import { describe, it, expect, vi } from 'vitest';
import { NO_INSETS, type Insets } from '../map-surface.ts';
import { mapPadding } from './maplibre-padding.ts';

function subject() {
	let moving = false;
	let end: (() => void) | undefined;
	const unsubscribe = vi.fn();
	let longitude = 8;
	let active = NO_INSETS;
	const settled = vi.fn(() => ({ longitude, top: active.top }));
	const layout = vi.fn((insets: Insets) => {
		active = insets;
		// Simulate the immediate movement event from a nonanimated correction.
		end?.();
	});
	const padding = mapPadding(
		{
			isMoving: () => moving,
			on: (_event, update) => {
				end = update;
				return { unsubscribe };
			}
		},
		layout,
		settled
	);
	return {
		padding,
		settled,
		layout,
		unsubscribe,
		pan: () => {
			moving = true;
		},
		finish: (at: number) => {
			longitude = at;
			moving = false;
			end?.();
		}
	};
}

describe('the visible map during a camera movement', () => {
	it('settles once on the final pan with the latest credit and panel sizes', async () => {
		const { padding, settled, layout, pan, finish } = subject();
		padding.credits(40);
		pan();
		padding.credits(80);
		padding.panel({ ...NO_INSETS, left: 320 });
		padding.credits(24);
		expect(layout).toHaveBeenCalledTimes(1);
		finish(9);
		expect(settled).toHaveBeenCalledTimes(1);
		await Promise.resolve();
		expect(layout).toHaveBeenLastCalledWith({ ...NO_INSETS, left: 320, top: 24 });
		expect(settled).toHaveBeenCalledTimes(2);
		expect(settled).toHaveNthReturnedWith(1, { longitude: 8, top: 40 });
		expect(settled).toHaveNthReturnedWith(2, { longitude: 9, top: 24 });
		finish(10);
		expect(settled).toHaveBeenCalledTimes(3);
		expect(layout).toHaveBeenCalledTimes(2);
	});
	it('waits again when another movement starts before the correction', async () => {
		const { padding, settled, layout, pan, finish } = subject();
		pan();
		padding.credits(44);
		finish(9);
		pan();
		await Promise.resolve();
		expect(layout).not.toHaveBeenCalled();
		finish(10);
		await Promise.resolve();
		expect(settled).toHaveReturnedWith({ longitude: 10, top: 44 });
	});
	it('discards a queued correction when the map goes away', async () => {
		const { padding, settled, layout, pan, finish, unsubscribe } = subject();
		pan();
		padding.credits(44);
		finish(9);
		padding.destroy();
		await Promise.resolve();
		expect(unsubscribe).toHaveBeenCalledOnce();
		expect(layout).not.toHaveBeenCalled();
		expect(settled).not.toHaveBeenCalled();
	});
});
