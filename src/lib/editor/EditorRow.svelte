<!--
	One thing Edit Route offers, as a row of a grouped list: a glyph and its
	name, the iOS app's PlaceCardActionLabel. While it cannot be done, it says
	so and ignores a press, but keeps the focus: every row here is held while
	a way is being found, and a row the keyboard is on would otherwise drop
	it onto the page. A row that is busy shows it turning.
-->
<script lang="ts">
	import type { LucideIcon } from '@lucide/svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	interface Props {
		label: string;
		icon: LucideIcon;
		/** For a screen that moves the focus onto it once what it did has been drawn. */
		id?: string;
		unavailable?: boolean;
		/** Whether what it does is under way. */
		busy?: boolean;
		onclick: () => void;
	}

	let { label, icon: Icon, id, unavailable = false, busy = false, onclick }: Props = $props();
</script>

<li>
	<button
		type="button"
		class="row"
		{id}
		aria-disabled={unavailable ? 'true' : undefined}
		onclick={(event) => {
			// Safari leaves a clicked button unfocused. Give a dialog a target to return to.
			event.currentTarget.focus({ preventScroll: true });
			if (!unavailable) onclick();
		}}
	>
		<Icon size={20} aria-hidden="true" />
		<span class="label">{label}</span>
		{#if busy}<span class="busy"><LoaderCircle size={18} aria-hidden="true" /></span>{/if}
	</button>
</li>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		min-height: var(--tap-target);
		padding: var(--space-2) var(--space-4);
		color: var(--accent);
		text-align: start;
		transition: background-color var(--duration-quick) ease-out;
	}

	/* The ring inside the card, whose corners would clip it outside. */
	.row:focus-visible {
		outline-offset: -3px;
	}

	.row:active:not([aria-disabled='true']) {
		background: var(--fill);
	}

	.row[aria-disabled='true'] {
		opacity: 0.45;
		cursor: default;
	}

	.label {
		flex: 1;
		font: var(--text-body);
	}

	.busy {
		display: grid;
		color: var(--secondary-label);
		animation: turn 1s linear infinite;
	}

	@keyframes turn {
		to {
			transform: rotate(1turn);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.busy {
			animation: none;
		}
	}
</style>
