<!--
	A button that is only a glyph. It always carries a label, because a glyph
	says nothing to a screen reader, and shows it on hover too. Compact for a
	row of several, where three full targets would leave the row's words no
	room.
-->
<script lang="ts">
	import type { LucideIcon } from '@lucide/svelte';

	interface Props {
		label: string;
		/** For a screen that moves the focus onto it once what it did has been drawn. */
		id?: string;
		icon: LucideIcon;
		tone?: 'standard' | 'destructive';
		compact?: boolean;
		disabled?: boolean;
		onclick: () => void;
	}

	let {
		label,
		id,
		icon: Icon,
		tone = 'standard',
		compact = false,
		disabled = false,
		onclick
	}: Props = $props();
</script>

<button
	type="button"
	class={['icon-button', tone, { compact }]}
	{id}
	aria-label={label}
	title={label}
	{disabled}
	{onclick}
>
	<Icon size={compact ? 18 : 20} aria-hidden="true" />
</button>

<style>
	.icon-button {
		display: grid;
		flex: none;
		place-items: center;
		width: var(--tap-target);
		height: var(--tap-target);
		border-radius: 50%;
		color: var(--accent);
		transition: background-color var(--duration-quick) ease-out;
	}

	.compact {
		width: var(--tap-target-compact);
		height: var(--tap-target-compact);
	}

	.icon-button:disabled {
		opacity: 0.35;
	}

	.icon-button:hover:not(:disabled),
	.icon-button:active:not(:disabled) {
		background: var(--fill);
	}

	.destructive {
		color: var(--destructive);
	}
</style>
