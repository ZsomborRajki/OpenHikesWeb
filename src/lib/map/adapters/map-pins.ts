//
// The markers on a map, kept by their ids: what both maps draw their pins
// with, each through hooks of its own, the sketch with plain elements and
// the OpenHikes map with MapLibre's markers.
//
// A marker shown already is moved and relabeled where it stands, never drawn
// again (`marker-diff.ts`), so a stop under a pointer stays under it while a
// leg lands, and a stop being moved by the arrow keys keeps the focus. The
// one being dragged is not moved at all until it is let go: the pointer has
// it. Once it is let go and the drop reported, it is put back where its
// marker is (`settle`), and goes wherever the screen moves the marker: a
// drop the screen does not take, a handle pulled past its line's end, leaves
// no pin where nothing is. The pins stay in the order they were handed in,
// which is the order Tab reaches them in.
//
// A pin is a picture with a name, or, for one that can be moved, a button,
// as the iOS app makes a stop's pin an element a hand can grab and VoiceOver
// can reach. Its glyph, a stop's number, is written on it.
//

import type { ScreenPoint } from '../line-hit.ts';
import { nudgeFor, stepFor } from '../map-keys.ts';
import type { Insets, MapMarker, MarkerStep } from '../map-surface.ts';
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
	#held: string | null = null;
	#dragOrigin: object | undefined;
	#revision = 0;

	/** A pointer can go down before the map recognizes a drag. */
	get revision(): number {
		return this.#revision;
	}

	get held(): string | null {
		return this.#held;
	}

	set held(id: string | null) {
		this.#held = id;
		if (id === null) document.removeEventListener('keydown', this.#cancelDrag);
		else document.addEventListener('keydown', this.#cancelDrag);
	}

	/** Escape puts the pin back. The pointer's later release has no move to report. */
	readonly #cancelDrag = (event: KeyboardEvent): void => {
		const id = this.held;
		if (id === null || event.key !== 'Escape' || event.defaultPrevented || event.isComposing)
			return;
		const target = event.target;
		if (
			target instanceof HTMLElement &&
			(target.isContentEditable ||
				target.closest(
					'input:not([type="checkbox"],[type="radio"]),textarea,select,dialog,[role="textbox"],[role="menu"]'
				))
		)
			return;
		event.preventDefault();
		this.#putBack();
	};

	#putBack(): void {
		const id = this.held;
		if (id === null) return;
		this.held = null;
		this.settle(id);
	}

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
	show(markers: readonly MapMarker[], dragOrigin?: object): void {
		if (dragOrigin !== this.#dragOrigin) {
			this.#revision += 1;
			this.#putBack();
		}
		this.#dragOrigin = dragOrigin;
		const { added, changed, removed } = markerChanges(this.markers, markers);
		for (const id of removed) {
			if (id === this.held) this.held = null;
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

	/**
	 * Puts the pin of `id`, let go, where its marker is: where the screen
	 * has it, until the screen moves it, whatever the drop was.
	 */
	settle(id: string): void {
		const shown = this.#shown.get(id);
		if (shown !== undefined && id !== this.held) this.#hooks.update(shown.pin, shown.marker, false);
	}

	/**
	 * Only places wholly inside the uncovered map join the tab order.
	 * The list offers all results, including those outside the view.
	 */
	limitFocus(
		container: HTMLElement,
		covered: Insets,
		project: (marker: MapMarker) => ScreenPoint
	): void {
		const { left, right, top, bottom } = covered;
		const width = container.clientWidth - right;
		const height = container.clientHeight - bottom;
		const radius = 16; // Half the compact tap target.
		for (const { marker, pin } of this.#shown.values()) {
			if (!marker.action) continue;
			const { x, y } = project(marker);
			const visible =
				x >= left + radius && x <= width - radius && y >= top + radius && y <= height - radius;
			const element = this.#hooks.elementOf(pin);
			const tabIndex = visible ? 0 : -1;
			if (element.tabIndex !== tabIndex) element.tabIndex = tabIndex;
		}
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
	const pin = document.createElement(marker.draggable || marker.action ? 'button' : 'div');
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
	if (marker.role === 'stop') pin.dataset.stopId = marker.id;
	else delete pin.dataset.stopId;
	pin.textContent = marker.glyph ?? '';
	if (marker.action) {
		const action = marker.action;
		if (action.current) pin.setAttribute('aria-current', 'true');
		else pin.removeAttribute('aria-current');
		if (action.icon) {
			const icon = document.createElement('img');
			icon.alt = '';
			icon.src = '/map/icons/carto-' + action.icon + '.svg';
			icon.draggable = false;
			pin.append(icon);
		}
		if (action.navigates) pin.removeAttribute('aria-haspopup');
		else pin.setAttribute('aria-haspopup', 'dialog');
		pin.onclick = () => {
			pin.focus({ preventScroll: true });
			action.open();
		};
	}
}

/** What the arrow keys on a pin that can be moved do, as `map-keys.ts` has them. */
export interface PinKeys {
	/** Whether the pin is a handle just now, which its keys step along its line. */
	isHandle(): boolean;
	/** Any other pin moved across the map: how far, on the screen. */
	nudge(by: ScreenPoint): void;
	/** A handle stepped along its line, a long step with Shift. */
	step(by: MarkerStep, isLong: boolean): void;
}

/**
 * Has the arrow keys on `pin` move it, as `keys` say. The map under it does
 * not see them, so it does not move too.
 */
export function moveOnKeys(pin: HTMLElement, keys: PinKeys): void {
	pin.addEventListener('keydown', (event) => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const move = keyedMove(event, keys);
		if (move === null) return;
		event.preventDefault();
		event.stopPropagation();
		move();
	});
}

function keyedMove({ key, shiftKey }: KeyboardEvent, keys: PinKeys): (() => void) | null {
	if (keys.isHandle()) {
		const by = stepFor(key);
		return by === null ? null : () => keys.step(by, shiftKey);
	}
	const by = nudgeFor(key, shiftKey);
	return by === null ? null : () => keys.nudge(by);
}
