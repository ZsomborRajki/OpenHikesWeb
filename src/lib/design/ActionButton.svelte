<!--
	A capsule button with words on it. A link when it goes somewhere, a button
	when it does something, and the same to look at either way.

	One that may stop doing anything while the keyboard is on it is
	`unavailable` rather than `disabled`: it keeps the focus, says it is
	unavailable, and ignores a press, where a disabled one would drop the
	focus onto the page.
-->
<script lang="ts">
	import type { LucideIcon } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		/** `prominent` for the one thing a screen is for. */
		variant?: 'prominent' | 'standard' | 'destructive';
		href?: string;
		/** Whether it sends the form it is in, as Enter in the form's field does. */
		submit?: boolean;
		disabled?: boolean;
		/** Shown as disabled, and pressing it does nothing, but it keeps the focus. */
		unavailable?: boolean;
		/** For a screen that moves the focus onto it once what it did has been drawn. */
		id?: string;
		icon?: LucideIcon;
		shortcuts?: string;
		describedBy?: string;
		onclick?: () => void;
		children: Snippet;
	}

	let {
		variant = 'standard',
		href,
		submit = false,
		disabled = false,
		unavailable = false,
		id,
		icon: Icon,
		shortcuts,
		describedBy,
		onclick,
		children
	}: Props = $props();
</script>

{#snippet content()}
	{#if Icon}<Icon size={18} aria-hidden="true" />{/if}
	<span>{@render children()}</span>
{/snippet}

{#if href !== undefined}
	<a class="button {variant}" {id} {href}>{@render content()}</a>
{:else}
	<button
		type={submit ? 'submit' : 'button'}
		class="button {variant}"
		{id}
		{disabled}
		aria-keyshortcuts={shortcuts}
		aria-describedby={describedBy}
		aria-disabled={unavailable ? 'true' : undefined}
		onclick={(event) => {
			// Safari leaves a clicked button unfocused. Give a dialog a target to return to.
			event.currentTarget.focus({ preventScroll: true });
			if (!unavailable) onclick?.();
		}}
	>
		{@render content()}
	</button>
{/if}

<style>
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-height: var(--tap-target);
		padding: 0 var(--space-4);
		border-radius: 999px;
		background: var(--fill);
		color: var(--accent);
		font: var(--text-headline);
		text-align: center;
		overflow-wrap: anywhere;
		transition:
			background-color var(--duration-quick) ease-out,
			transform var(--duration-quick) ease-out;
	}

	.button:disabled,
	.button[aria-disabled='true'] {
		opacity: 0.45;
		cursor: default;
	}

	.button:active:not(:disabled, [aria-disabled='true']) {
		background: var(--fill-pressed);
		transform: scale(0.97);
	}

	.prominent {
		background: var(--accent);
		color: var(--on-accent);
	}

	.prominent:active:not(:disabled, [aria-disabled='true']) {
		background: var(--accent);
		filter: brightness(0.92);
	}

	.destructive {
		color: var(--destructive);
	}
</style>
