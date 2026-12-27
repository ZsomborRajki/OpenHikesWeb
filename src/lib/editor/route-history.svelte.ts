// Keep just the steps (including the paths a router found) and cuts, never a
// measured copy of a long recording for each move of a handle. Selecting a
// stretch is a preview until a change is made, just as in an edit link.

import { EditHistory } from '#lib/general/edit-history.svelte.ts';
import {
	addressedEdit,
	hasChanges,
	beforeLink,
	restoredSession,
	type EditSession
} from './edit-session.ts';

type SavedEdit = ReturnType<typeof addressedEdit>;

export class RouteHistory {
	readonly #edits = new EditHistory<SavedEdit>();

	canUndo(session: EditSession): boolean {
		return this.#edits.canUndo || hasChanges(session);
	}

	get canRedo(): boolean {
		return this.#edits.canRedo;
	}

	record(before: EditSession): void {
		this.#edits.record(addressedEdit(before));
	}

	restore(session: EditSession, direction: 'undo' | 'redo'): EditSession {
		const current = addressedEdit(session);
		const saved =
			direction === 'undo'
				? this.#edits.undo(current, () => {
						const previous = beforeLink(session);
						return previous === null ? null : addressedEdit(previous);
					})
				: this.#edits.redo(current);
		return saved === null ? session : restoredSession(session, saved);
	}
}
