// SustainedSpeedAccumulator.swift. Each fix can spoil two adjacent windows.
// Taking the slowest of three leaves one measured without that fix. A bend
// can make this lower than the average, which is intentional.

import { distanceMeters } from '#lib/general/geodesy.ts';
import type { RoutePoint } from './route.ts';

// MovementThresholds.swift
const WINDOW_SECONDS = 30;
const MAXIMUM_ON_FOOT = 8;

interface Sample {
	point: RoutePoint;
	seconds: number;
	speed: number | undefined;
	pair: number | undefined;
}

export class SustainedSpeed {
	#window: Sample[] = [];
	#start = 0;
	maximum: number | null = null;

	record(point: RoutePoint & { readonly inferred?: boolean }) {
		if (point.startsSegment || point.inferred) this.#reset();
		const { seconds } = point;
		if (seconds === undefined) return;
		const latest = this.#window.at(-1);
		if (latest) {
			const elapsed = seconds - latest.seconds;
			if (elapsed <= 0) return;
			// Check the leg, since a lift can turn inside a window.
			if (distanceMeters(latest.point, point) > MAXIMUM_ON_FOOT * elapsed) this.#reset();
		}
		this.#measure(point, seconds);
	}

	#measure(point: RoutePoint, seconds: number) {
		const anchor = this.#anchor(seconds);
		const speed = anchor && distanceMeters(anchor.point, point) / (seconds - anchor.seconds);
		const pair =
			speed !== undefined && anchor?.speed !== undefined
				? Math.min(speed, anchor.speed)
				: undefined;
		if (speed !== undefined && anchor?.pair !== undefined) {
			const held = Math.min(speed, anchor.pair);
			if (held > (this.maximum ?? 0)) this.maximum = held;
		}
		this.#window.push({ point, seconds, speed, pair });
	}

	#reset() {
		this.#window.length = 0;
		this.#start = 0;
	}

	#anchor(seconds: number) {
		const cutoff = seconds - WINDOW_SECONDS;
		while ((this.#window[this.#start + 1]?.seconds ?? Infinity) <= cutoff) this.#start++;
		// Copy only when at least half the samples have expired, even for
		// a dense GPX track with fractional seconds.
		if (this.#start > 64 && this.#start * 2 >= this.#window.length) {
			this.#window = this.#window.slice(this.#start);
			this.#start = 0;
		}
		const first = this.#window[this.#start];
		return first && first.seconds <= cutoff ? first : undefined;
	}
}
