//
// The markers on a map, kept by their ids: what both maps draw their pins
// with, each through hooks of its own, the sketch with plain elements and
// the OpenHikes map with MapLibre's markers.
//
// A marker shown already is moved and relabeled where it stands, never drawn
// again (`marker-diff.ts`), so a stop under a pointer stays under it while a
// leg lands, and a stop being moved by the arrow keys keeps the focus. The
// one being dragged is not moved at all until it is let go: the pointer has
// it. The pins stay in the order they were handed in, which is the order Tab
// reaches them in.
//
// A pin is a picture with a name, or, for one that can be moved, a button,
// as the iOS app makes a stop's pin an element a hand can grab and VoiceOver
// can reach. Its glyph, a stop's number, is written on it.
//

import type { ScreenPoint } from '../line-hit.ts';
import { nudgeFor } from '../map-keys.ts';
import type { MapMarker } from '../map-surface.ts';
import { markerChanges } from '../marker-diff.ts';

/** How a map makes, moves and takes away one pin. */
export interface PinHooks<Pin> {
	create(marker: MapMarker): Pin;
	/** `pin` drawn as `marker` says, and moved to it unless `isHeld`: being dragged. */
	update(pin: Pin, marker: MapMarker, isHeld: boolean): void;
	remove(pin: Pin): void;
	elementOf(pin: Pin): HTMLElement;
}

export class MapPins<Pin> {
	readonly #hooks: PinHooks<Pin>;
	readonly #shown = new Map<string, { marker: MapMarker; readonly pin: Pin }>();
	/** The id of the marker a pointer is dragging, which is left where the pointer has it. */
	held: string | null = null;

	constructor(hooks: PinHooks<Pin>) {
		this.#hooks = hooks;
	}

	/** Every marker shown, in the order it was handed in. */
	get markers(): MapMarker[] {
		return [...this.#shown.values()].map((shown) => shown.marker);
	}

	/** The marker shown under `id`, as it was last handed in. */
	markerOf(id: string): MapMarker | null {
		return this.#shown.get(id)?.marker ?? null;
	}

	/** The pin drawn for `id`. */
	pinOf(id: string): Pin | null {
		return this.#shown.get(id)?.pin ?? null;
	}

	/** Shows `markers` in place of those shown, keeping every pin whose id is in both. */
	show(markers: readonly MapMarker[]): void {
		const { added, changed, removed } = markerChanges(this.markers, markers);
		for (const id of removed) {
			const shown = this.#shown.get(id);
			if (shown !== undefined) this.#hooks.remove(shown.pin);
			this.#shown.delete(id);
		}
		for (const marker of changed) {
			const shown = this.#shown.get(marker.id);
			if (shown === undefined) continue;
			this.#hooks.update(shown.pin, marker, marker.id === this.held);
			shown.marker = marker;
		}
		for (const marker of added) {
			this.#shown.set(marker.id, { marker, pin: this.#hooks.create(marker) });
		}
		this.#reorder(markers);
	}

	/** Takes every pin away. */
	clear(): void {
		this.show([]);
	}

	/** Puts the pins in the order of `markers`, moving only those out of place. */
	#reorder(markers: readonly MapMarker[]): void {
		// The map keeps its own order of ids too, for `markers`.
		const ordered = markers.flatMap((marker) => {
			const shown = this.#shown.get(marker.id);
			return shown === undefined ? [] : [[marker.id, shown] as const];
		});
		this.#shown.clear();
		for (const [id, shown] of ordered) this.#shown.set(id, shown);
		const elements = ordered.map(([, shown]) => this.#hooks.elementOf(shown.pin));
		for (let index = 1; index < elements.length; index++) {
			const [before, element] = [elements[index - 1], elements[index]];
			if (before === undefined || element === undefined) continue;
			if (before.nextElementSibling !== element) before.after(element);
		}
	}
}

/**
 * The element `marker` is drawn as: a button for one that can be moved, a
 * picture otherwise, named for someone who cannot see it, and classed
 * `<prefix>-pin <prefix>-pin-<role>`.
 */
export function pinElement(marker: MapMarker, prefix: string): HTMLElement {
	const pin = document.createElement(marker.draggable ? 'button' : 'div');
	if (pin instanceof HTMLButtonElement) pin.type = 'button';
	else pin.setAttribute('role', 'img');
	labelPin(pin, marker, prefix);
	return pin;
}

/**
 * `pin` drawn as `marker` says, wherever it stands. Its other classes stay:
 * an engine may keep classes of its own on it.
 */
export function labelPin(pin: HTMLElement, marker: MapMarker, prefix: string): void {
	const roleClass = `${prefix}-pin-${marker.role}`;
	for (const name of [...pin.classList]) {
		if (name.startsWith(`${prefix}-pin-`) && name !== roleClass) pin.classList.remove(name);
	}
	pin.classList.add(`${prefix}-pin`, roleClass);
	pin.setAttribute('aria-label', marker.label);
	pin.textContent = marker.glyph ?? '';
}

/**
 * Has the arrow keys on `pin` move it, through `nudge`: how far, on the
 * screen. The map under it does not see them, so it does not move too.
 */
export function nudgeOnKeys(pin: HTMLElement, nudge: (by: ScreenPoint) => void): void {
	pin.addEventListener('keydown', (event) => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const by = nudgeFor(event.key, event.shiftKey);
		if (by === null) return;
		event.preventDefault();
		event.stopPropagation();
		nudge(by);
	});
}
