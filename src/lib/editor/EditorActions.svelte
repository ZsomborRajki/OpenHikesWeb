<!--
	What to do with the edit: download the edited line as a GPX file, the web's
	Save, or start over, the web's Revert to Original (RouteTrimView.swift).

	Download asks for a name first, as the trail maker's does, its field
	showing the name the file gets if it is left blank: the line's own.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
	import Download from '@lucide/svelte/icons/download';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Dialog from '#lib/design/Dialog.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		/** Whether there is any change to drop. */
		canStartOver: boolean;
		/** The name the file gets when it is given none. */
		title: string;
		onDownload: (title: string) => void;
		onStartOver: () => void;
	}

	let { canStartOver, title, onDownload, onStartOver }: Props = $props();

	let naming = $state(false);

	let name = $state('');

	function askForName(): void {
		name = '';
		naming = true;
	}

	function download(event: SubmitEvent): void {
		event.preventDefault();
		naming = false;
		onDownload(trimmedAsTheAppTrims(name) || title);
	}
</script>

<ActionRow>
	<ActionButton variant="prominent" icon={Download} onclick={askForName}>
		{t.downloadGpx}
	</ActionButton>
	<ActionButton
		variant="destructive"
		icon={RotateCcw}
		unavailable={!canStartOver}
		onclick={onStartOver}
	>
		{t.startOver}
	</ActionButton>
</ActionRow>

<Dialog bind:open={naming} title={t.nameRoute} message={t.nameRouteHint}>
	<form onsubmit={download}>
		<input type="text" aria-label={t.name} maxlength={128} placeholder={title} bind:value={name} />
		<div class="choices">
			<ActionButton onclick={() => (naming = false)}>{t.cancel}</ActionButton>
			<ActionButton variant="prominent" submit>{t.download}</ActionButton>
		</div>
	</form>
</Dialog>

<style>
	form {
		display: grid;
		gap: var(--space-3);
	}

	input {
		min-height: var(--tap-target);
		padding: 0 var(--space-3);
		border: 0.5px solid var(--separator);
		border-radius: var(--radius-control);
		background: var(--group);
		font: var(--text-body);
	}

	input::placeholder {
		color: var(--secondary-label);
	}

	.choices {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}
</style>
