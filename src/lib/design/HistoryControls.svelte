<!-- The same commands in either screen. Leave the browser its own text
     editing and leave a dialog or menu its own keys. -->
<script lang="ts">
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import { tick } from 'svelte';
	import ActionButton from './ActionButton.svelte';
	import ActionRow from './ActionRow.svelte';

	interface Props {
		t: { undo: string; redo: string };
		model: {
			readonly canUndo: boolean;
			readonly canRedo: boolean;
			undo(): void;
			redo(): void;
		};
		onEscape?: () => void;
		onRemove?: (id: string) => void;
	}

	let { t, model, onEscape, onRemove }: Props = $props();
	const id = $props.id();

	async function travel(direction: 'undo' | 'redo'): Promise<void> {
		if (direction === 'undo' ? !model.canUndo : !model.canRedo) return;
		model[direction]();
		await tick();
		// The shortcut may have removed the very pin or row with the focus.
		if (document.activeElement === document.body) {
			document.getElementById(model.canUndo ? id + '-undo' : id + '-redo')?.focus();
		}
	}

	function ownsKeys(target: HTMLElement): boolean {
		return (
			target.isContentEditable ||
			target.closest(
				'input:not([type="checkbox"],[type="radio"]),textarea,select,dialog,[role="textbox"],[role="menu"]'
			) !== null
		);
	}

	function shortcut(event: KeyboardEvent): void {
		if (event.defaultPrevented || event.isComposing || event.altKey) return;
		const target = event.target;
		if (!(target instanceof HTMLElement) || ownsKeys(target)) return;
		if (event.ctrlKey !== event.metaKey && event.key.toLowerCase() === 'z') {
			event.preventDefault();
			void travel(event.shiftKey ? 'redo' : 'undo');
		} else if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
			plainKey(event, target);
		}
	}

	function plainKey(event: KeyboardEvent, target: HTMLElement): void {
		if (event.key === 'Escape') onEscape?.();
		if (event.key !== 'Delete' && event.key !== 'Backspace') return;
		const stop = target.closest<HTMLElement>('[data-stop-id]')?.dataset.stopId;
		if (stop === undefined || !onRemove) return;
		event.preventDefault();
		if (!event.repeat) onRemove(stop);
	}
</script>

<svelte:window onkeydown={shortcut} />

<ActionRow>
	<ActionButton
		id="{id}-undo"
		shortcuts="Meta+Z Control+Z"
		icon={Undo2}
		unavailable={!model.canUndo}
		onclick={() => void travel('undo')}
	>
		{t.undo}
	</ActionButton>
	<ActionButton
		id="{id}-redo"
		shortcuts="Meta+Shift+Z Control+Shift+Z"
		icon={Redo2}
		unavailable={!model.canRedo}
		onclick={() => void travel('redo')}
	>
		{t.redo}
	</ActionButton>
</ActionRow>
