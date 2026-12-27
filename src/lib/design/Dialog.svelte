<!--
	An alert over the page: a title, a sentence, and what to do, with the
	page dimmed behind it. A native modal `<dialog>`, so the browser keeps the
	focus inside it and Escape closes it, and the focus goes back where it was
	when it closes.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		title: string;
		message: string;
		/** Whatever goes under the sentence: a field, and the buttons. */
		children: Snippet;
	}

	let { open = $bindable(), title, message, children }: Props = $props();

	const id = $props.id();

	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (dialog === undefined || open === dialog.open) return;
		if (open) dialog.showModal();
		else dialog.close();
	});
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	aria-describedby="{id}-message"
	oncancel={() => (open = false)}
	onclose={(event) => {
		// Native close can arrive after focus has already opened the dialog again.
		if (!event.currentTarget.open) open = false;
	}}
>
	<h2 id="{id}-title">{title}</h2>
	<p id="{id}-message">{message}</p>
	{@render children()}
</dialog>

<style>
	dialog {
		width: min(340px, calc(100vw - 2 * var(--space-6)));
		padding: var(--space-5);
		border: 0;
		border-radius: var(--radius-panel);
		background: var(--material);
		box-shadow: var(--shadow);
		color: var(--label);
		text-align: center;
		backdrop-filter: var(--material-blur);
	}

	dialog[open] {
		display: grid;
		gap: var(--space-3);
	}

	dialog::backdrop {
		background: var(--scrim);
	}

	h2 {
		font: var(--text-headline);
		overflow-wrap: anywhere;
	}

	p {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
